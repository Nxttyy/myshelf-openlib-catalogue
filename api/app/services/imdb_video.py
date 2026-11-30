"""
A film's videos from IMDb: trailers first, then clips, for the trailer
theater.

IMDb has no public video API. This uses the GraphQL endpoint imdb.com's own
pages call (caching.graphql.imdb.com), which is unofficial: it can change or
start refusing us without notice. Every failure here is soft; callers get an
empty list and the UI falls back to a YouTube search.

Playable links are signed and expire within about two days, so the database
keeps only what's stable (video ID, kind, name, length, thumbnail) in
films.videos, and links are cached in memory until shortly before they
expire. The videos stream from IMDb's CDN straight to the browser.
"""

import logging
import re
import time
from datetime import datetime, timedelta

import httpx
from sqlalchemy.orm.attributes import flag_modified
from sqlmodel.ext.asyncio.session import AsyncSession

from app.models.film import Film

log = logging.getLogger(__name__)

ENDPOINT = "https://caching.graphql.imdb.com/"
HEADERS = {"content-type": "application/json", "x-imdb-client-name": "imdb-web-next"}
TIMEOUT = 10.0
MAX_VIDEOS = 24
# Film videos rarely change; look again after this.
RECHECK_AFTER = timedelta(days=30)
# Drop cached links this long before IMDb says they expire.
LINK_MARGIN = 3600
# videoStrip, not primaryVideos: primaryVideos skips some trailers (Heat's).
QUERY = """
query ($id: ID!) {
  title(id: $id) {
    videoStrip(first: 50) {
      edges { node {
        id
        name { value }
        primaryTitle { id }
        contentType { displayName { value } }
        runtime { value }
        thumbnail { url }
        playbackURLs { url videoMimeType videoDefinition }
      } }
    }
  }
}
"""
# Order in the carousel; anything else goes last.
KIND_ORDER = {"trailer": 0, "teaser": 1, "clip": 2, "featurette": 3}
DEFINITIONS = {"DEF_1080p": "1080p", "DEF_720p": "720p", "DEF_480p": "480p", "DEF_SD": "sd"}
_EXPIRES = re.compile(r"[?&]Expires=(\d+)")
# Amazon image URLs resize by suffix; IMDb's thumbnails can be 4500px wide.
_AMAZON_V1 = re.compile(r"\._V1_[^/]*?\.(jpe?g|png)$")


def _small(url: str | None, width: int = 960) -> str | None:
    if not url:
        return None
    return _AMAZON_V1.sub(rf"._V1_QL75_UX{width}_.\1", url) if _AMAZON_V1.search(url) else url

# imdb_id → (drop_at, videos with links)
_links: dict[str, tuple[float, list[dict]]] = {}
_LINKS_MAX = 300


async def _fetch(imdb_id: str) -> list[dict] | None:
    """The film's own videos with playable links, or None if IMDb failed."""
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT) as client:
            response = await client.post(ENDPOINT, headers=HEADERS, json={"query": QUERY, "variables": {"id": imdb_id}})
        data = response.json()
    except (httpx.HTTPError, ValueError) as exc:
        log.warning("IMDb videos for %s failed: %s", imdb_id, exc)
        return None
    title = (data.get("data") or {}).get("title")
    if title is None:
        if data.get("errors"):
            log.warning("IMDb videos for %s: %s", imdb_id, data["errors"][:1])
            return None
        return []  # unknown title
    videos = []
    for edge in ((title.get("videoStrip") or {}).get("edges") or []):
        node = edge.get("node") or {}
        # Roundups ("25 Movies That ...") list the film too; keep its own.
        if ((node.get("primaryTitle") or {}).get("id")) != imdb_id:
            continue
        mp4 = {
            DEFINITIONS[p["videoDefinition"]]: p["url"]
            for p in node.get("playbackURLs") or []
            if p.get("videoMimeType") == "MP4" and p.get("videoDefinition") in DEFINITIONS and p.get("url")
        }
        if not mp4 or not node.get("id"):
            continue
        kind = (((node.get("contentType") or {}).get("displayName") or {}).get("value") or "Video").strip()
        videos.append({
            "vi": node["id"],
            "kind": kind,
            "name": ((node.get("name") or {}).get("value") or kind).strip(),
            "secs": (node.get("runtime") or {}).get("value"),
            "thumb": _small((node.get("thumbnail") or {}).get("url")),
            "mp4": mp4,
        })
    # Stable sort: IMDb's own order within each kind.
    videos.sort(key=lambda v: KIND_ORDER.get(v["kind"].lower(), 9))
    return videos[:MAX_VIDEOS]


def _drop_at(videos: list[dict]) -> float:
    """When the soonest link expires, less a margin; an hour if unknown."""
    stamps = [int(m.group(1)) for v in videos for url in v["mp4"].values() if (m := _EXPIRES.search(url))]
    return (min(stamps) if stamps else time.time() + 2 * LINK_MARGIN) - LINK_MARGIN


def _stable(videos: list[dict]) -> dict:
    return {
        "checked_at": datetime.utcnow().isoformat(timespec="seconds"),
        "items": [{k: v[k] for k in ("vi", "kind", "name", "secs", "thumb")} for v in videos],
    }


def _stale(film: Film) -> bool:
    checked = (film.videos or {}).get("checked_at")
    if not checked:
        return True
    try:
        return datetime.utcnow() - datetime.fromisoformat(checked) > RECHECK_AFTER
    except ValueError:
        return True


async def videos_for(session: AsyncSession, film: Film) -> list[dict]:
    """The film's videos with fresh playable links ([] when there are none
    or IMDb isn't answering). Updates films.videos as a side effect."""
    imdb_id = film.imdb_id  # the commit below expires the row
    cached = _links.get(imdb_id)
    if cached and cached[0] > time.time():
        return cached[1]
    # Known to have none and checked recently: don't ask again.
    if not _stale(film) and not film.videos.get("items"):
        return []
    videos = await _fetch(imdb_id)
    if videos is None:
        return []
    film.videos = _stable(videos)
    flag_modified(film, "videos")
    session.add(film)
    await session.commit()
    if len(_links) >= _LINKS_MAX:
        now = time.time()
        for key in [k for k, (drop, _) in _links.items() if drop <= now] or list(_links)[: _LINKS_MAX // 4]:
            _links.pop(key, None)
    _links[imdb_id] = (_drop_at(videos), videos)
    return videos
