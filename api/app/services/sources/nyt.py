"""
New York Times best sellers (Books API, lists/overview), a feed of books for
the swipe deck's pool rather than a provider you can look an ISBN up in.

Each list entry is kept as a source of its book (kind "list_entry"), next to
the Open Library / Google records for its ISBN: it brings a short blurb, a
large cover and the list it was on, which becomes a subject ("Hardcover
Fiction"). Free key: 5 requests a minute, 500 a day; we use one a day.
"""

from app.config import settings
from app.services.isbn import isbn_identifiers
from app.services.sources.base import SourceRecord, empty_fields, get_json, https

NAME = "nyt"
OVERVIEW_URL = "https://api.nytimes.com/svc/books/v3/lists/overview.json"

# List name → subjects, so genres can be read off them (services/genres.py).
_LIST_SUBJECTS = {
    "fiction": ["Fiction"],
    "nonfiction": ["Nonfiction"],
    "advice": ["Self-help"],
    "young-adult": ["Young adult fiction"],
    "childrens": ["Juvenile fiction"],
    "picture-books": ["Picture books"],
    "graphic": ["Graphic novels"],
    "business": ["Business"],
    "science": ["Science"],
    "sports": ["Sports"],
    "travel": ["Travel"],
}


def configured() -> bool:
    return bool(settings.NYT_API_KEY)


async def best_sellers() -> list[SourceRecord]:
    """This week's entries across every list, once per ISBN."""
    raw = await get_json(NAME, OVERVIEW_URL, {"api-key": settings.NYT_API_KEY})
    out: dict[str, SourceRecord] = {}
    for lst in ((raw or {}).get("results") or {}).get("lists") or []:
        for book in lst.get("books") or []:
            isbn = (book.get("primary_isbn13") or "").strip()
            if not isbn or isbn in out:
                continue
            payload = {**book, "list_name": lst.get("display_name") or lst.get("list_name"),
                       "list_name_encoded": lst.get("list_name_encoded")}
            out[isbn] = SourceRecord(provider=NAME, external_id=isbn, kind="list_entry", payload=payload,
                                     url=https(book.get("amazon_product_url")))
    return list(out.values())


def normalize(kind: str, payload: dict) -> dict:
    if kind != "list_entry":
        raise ValueError(f"Unknown NYT payload kind: {kind}")
    f = empty_fields()
    title = (payload.get("title") or "").strip()
    f["title"] = title.title() if title.isupper() else title or None  # NYT titles are in capitals
    f["description"] = (payload.get("description") or "").strip() or None
    author = (payload.get("author") or "").strip()
    f["authors"] = [{"name": a.strip(), "url": None} for a in author.replace(" and ", ", ").split(",") if a.strip()]
    if payload.get("publisher"):
        f["publishers"] = [{"name": payload["publisher"]}]
    encoded = payload.get("list_name_encoded") or ""
    subjects = [s for key, names in _LIST_SUBJECTS.items() if key in encoded for s in names]
    if payload.get("list_name"):
        subjects.insert(0, payload["list_name"])
    f["subjects"] = [{"name": s, "url": None} for s in dict.fromkeys(subjects)]
    image = https(payload.get("book_image"))
    if image:
        f["covers"] = [{"small": image, "medium": image, "large": image}]
    f["identifiers"] = isbn_identifiers([i for i in (payload.get("primary_isbn13"), payload.get("primary_isbn10")) if i])
    f["extra"] = {"nyt": {"list": payload.get("list_name"), "rank": payload.get("rank"),
                          "weeks_on_list": payload.get("weeks_on_list")}}
    return f
