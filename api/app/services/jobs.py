"""
Background jobs, run inside the app: APScheduler on the FastAPI event loop,
started from the lifespan (main.py). No cron, no worker process.

With several uvicorn workers every one of them starts this, so a Postgres
advisory lock picks the one that runs the jobs: whoever holds the lock (on a
connection kept open for it) schedules them; the rest look again every few
minutes, and take over if the holder's connection goes away (it crashed or
restarted, and Postgres released its lock with the connection).

Jobs (services/harvest.py): the IMDb list once a day if it's a month old;
films, books, trailers and genres every hour; the NYT lists once a day;
a daily retry of cover and poster copies that failed when the book or film
was saved (services/media.py).
"""

import asyncio
import contextlib
from datetime import datetime, timedelta

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from sqlalchemy import text

from app.config import settings
from app.db import engine
from app.services import harvest, media

LOCK_KEY = 0x646F7261  # "dora"
RETRY_EVERY = 300  # seconds between tries for the lock, and between checks on it


def _log(msg: str) -> None:
    print(f"[jobs] {msg}", flush=True)


async def _safe(name: str, fn) -> None:
    try:
        await fn()
    except Exception as exc:  # one failed run must not stop the schedule
        _log(f"{name} failed: {exc!r}")


def _scheduler() -> AsyncIOScheduler:
    s = AsyncIOScheduler(job_defaults={"coalesce": True, "max_instances": 1, "misfire_grace_time": 3600})
    now = datetime.now()
    # Staggered first runs, so a restart doesn't fire everything at once.
    jobs = [
        ("imdb_list", harvest.refresh_imdb_list, timedelta(days=1), 2),
        ("genres", harvest.backfill_genres, timedelta(hours=1), 1),
        ("films", harvest.harvest_films, timedelta(hours=1), 10),
        ("books", harvest.harvest_books, timedelta(hours=1), 5),
        ("videos", harvest.prefetch_videos, timedelta(hours=1), 15),
        ("nyt", harvest.harvest_nyt, timedelta(days=1), 20),
        # covers and posters are copied on save; this retries the failures
        ("media", media.sweep, timedelta(days=1), 30),
    ]
    for name, fn, every, first_in in jobs:
        s.add_job(_safe, "interval", args=[name, fn], id=name, seconds=every.total_seconds(),
                  jitter=120, next_run_time=now + timedelta(minutes=first_in))
    return s


async def _run() -> None:
    while True:
        conn = None
        try:
            conn = await engine.connect()
            got = (await conn.execute(text("SELECT pg_try_advisory_lock(:k)"), {"k": LOCK_KEY})).scalar()
            if not got:
                await conn.close()
                conn = None
                await asyncio.sleep(RETRY_EVERY)
                continue
            _log("this process runs the background jobs")
            scheduler = _scheduler()
            scheduler.start()
            try:
                while True:  # hold the lock; if the connection dies, step down
                    await asyncio.sleep(RETRY_EVERY)
                    await conn.execute(text("SELECT 1"))
            finally:
                scheduler.shutdown(wait=False)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            _log(f"lost the job lock ({exc!r}), trying again shortly")
            await asyncio.sleep(RETRY_EVERY)
        finally:
            if conn is not None:
                # The lock belongs to the connection, and a pooled connection
                # outlives close(): let go of it first, or drop the connection.
                try:
                    await conn.execute(text("SELECT pg_advisory_unlock_all()"))
                    await conn.close()
                except Exception:
                    with contextlib.suppress(Exception):
                        await conn.invalidate()


def start() -> asyncio.Task | None:
    """Start competing for the job lock. Returns the task to cancel on shutdown."""
    if not settings.BACKGROUND_JOBS:
        return None
    return asyncio.create_task(_run())
