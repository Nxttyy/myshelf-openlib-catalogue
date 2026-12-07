"""
Broad book genres, read off a book's subjects.

Open Library and Google give thousands of free-text subjects ("Wizards --
Fiction", "Fiction, fantasy, epic", "Juvenile fiction"). Two books rarely
share one exactly, so for matching (the swipe deck) each book also gets a
few genres from the small vocabulary below. A subject maps to every genre
whose pattern it matches; a book keeps the first MAX_GENRES in subject order.
"""

import re

MAX_GENRES = 5

# (genre, pattern on the lower-cased subject). Order matters only for ties
# within one subject: the more specific genre comes first.
_VOCAB: list[tuple[str, str]] = [
    ("science fiction", r"science fiction|sci-fi|\bscifi\b|dystopia|space opera|cyberpunk|time travel"),
    ("fantasy", r"fantasy|wizard|magic\b|dragons?\b|sword and sorcery"),
    ("horror", r"horror|ghost stor|vampire|zombie|supernatural"),
    ("mystery", r"mystery|mysteries|detective|whodunit|sleuth"),
    ("thriller", r"thriller|suspense|espionage|\bspy\b|spies"),
    ("crime", r"\bcrime\b|criminal|murder|mafia|gangster"),
    ("romance", r"romance|love stor|romantic"),
    ("historical fiction", r"historical fiction|fiction, historical|historical novel"),
    ("adventure", r"adventure|action & adventure|sea stories"),
    ("war", r"\bwar\b|warfare|military|world war"),
    ("humor", r"humou?r|comic novel|satire|comedy|parod"),
    ("young adult", r"young adult|teen|adolescen"),
    ("children", r"juvenile|children|picture book|fairy tale"),
    ("graphic novels", r"graphic novel|comics?\b|manga|cartoons"),
    ("poetry", r"poetry|poems|poets|verse"),
    ("drama", r"\bdrama\b|plays\b|traged|theater|theatre"),
    ("short stories", r"short stor"),
    ("classics", r"\bclassics?\b|classic literature|classic fiction"),
    ("literary fiction", r"literary fiction|fiction, literary|fiction / literary|psychological fiction|domestic fiction"),
    ("biography", r"biograph|autobiograph"),
    ("memoir", r"memoir|personal narrative|diaries"),
    ("history", r"\bhistory\b(?! and criticism)|ancient|medieval"),
    ("philosophy", r"philosoph|ethics|stoic|existential|metaphysic"),
    ("religion", r"religio|theolog|christian|bible|islam|buddhis|spiritual|church"),
    ("politics", r"politic|government|democracy|socialism|communism|marxis"),
    ("economics", r"econom|capitalism|finance|money\b"),
    ("business", r"business|management|leadership|entrepreneur|marketing"),
    ("self-help", r"self-help|self help|personal development|success\b|happiness|habit"),
    ("psychology", r"psycholog|mental health|\bmind\b|behavio"),
    ("science", r"\bscience\b(?![ -]fiction)|physics|biology|chemistry|astronom|cosmolog|evolution|mathemat|neuroscience"),
    ("nature", r"nature|natural history|ecology|environment|animals|wildlife|climate"),
    ("technology", r"technolog|computer|programming|software|internet|artificial intelligence"),
    ("society", r"sociolog|anthropolog|culture|race relations|feminis|gender"),
    ("travel", r"travel|voyages|description and travel|journeys"),
    ("art", r"\bart\b|painting|photograph|architecture|design"),
    ("music", r"\bmusic|musicians|songs"),
    ("food", r"cook|food|recipes|cuisine"),
    ("sports", r"sport|football|baseball|basketball|soccer|athlet"),
    ("essays", r"essays"),
]
_COMPILED = [(g, re.compile(p)) for g, p in _VOCAB]
# Genres about the real world: a fiction subject ("Fiction, historical",
# "Science fiction") never gives one of these.
_NONFICTION = {
    "biography", "memoir", "history", "philosophy", "religion", "politics", "economics", "business",
    "self-help", "psychology", "science", "nature", "technology", "society", "travel", "essays",
}
_SKIP = ("nyt:", "series:", "collectionid", "in library", "protected daisy", "accessible book", "large type")
_FICTION = re.compile(r"(?<!non)(?<!non-)fiction|novel")


def genres_from(subjects: list) -> list[str]:
    """The book's genres, from its subjects ([{"name"}] or plain strings),
    most mentioned first. With plenty of subjects a genre needs two of them,
    so one stray subject ("Ecology" on Dune) doesn't make a genre."""
    votes: dict[str, int] = {}
    names = [(s.get("name") if isinstance(s, dict) else str(s or "")).lower() for s in subjects or []]
    names = [n for n in names if n and not n.startswith(_SKIP)]
    for name in names:
        fiction = bool(_FICTION.search(name))
        for genre, pattern in _COMPILED:
            if not (fiction and genre in _NONFICTION) and pattern.search(name):
                votes[genre] = votes.get(genre, 0) + 1
    ranked = sorted(votes, key=lambda g: -votes[g])  # stable: ties keep subject order
    need = 2 if len(names) >= 8 else 1
    return [g for i, g in enumerate(ranked) if i == 0 or votes[g] >= need][:MAX_GENRES]
