"""
Copy every book cover and film poster into the public media bucket now,
rather than waiting for the background sweep (services/media.py), which
does the same a couple of hundred at a time every ten minutes.

Usage (from api/, with the venv active; MEDIA_BUCKET and MEDIA_PUBLIC_URL set):

    python -m scripts.mirror_media
    python -m scripts.mirror_media --batch 500

Safe to stop and run again: it only copies what isn't copied yet. Images
that can't be fetched are retried a day later.
"""

import argparse
import asyncio

# Ensure the postgresql dialect is registered before model classes are imported.
import sqlalchemy.dialects.postgresql  # noqa: F401

from app.services import media, storage


async def main(batch: int) -> None:
    if not storage.media_configured():
        raise SystemExit("Set S3_* plus MEDIA_BUCKET and MEDIA_PUBLIC_URL first.")
    total = {"covers": 0, "posters": 0}
    while True:
        done = await media.sweep(batch)
        for k in total:
            total[k] += done[k]
        print(f"copied {total['covers']} covers, {total['posters']} posters so far", flush=True)
        if not (done["covers"] or done["posters"]):
            break


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--batch", type=int, default=300)
    asyncio.run(main(ap.parse_args().batch))
