from pathlib import Path

from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    APP_NAME: str = "Dora"
    DEBUG: bool = False
    OPENLIBRARY_BASE_URL: str = "https://openlibrary.org/api/volumes/brief/isbn"
    OPENLIBRARY_SEARCH_URL: str = "https://openlibrary.org/search.json"
    OPENLIBRARY_COVERS_URL: str = "https://covers.openlibrary.org/b/id"
    # Open Library asks clients to identify themselves with a contact address so
    # they can reach out before throttling. Sent in the User-Agent header.
    CONTACT_EMAIL: str = "nathnaelyirga@gmail.com"
    # Google Books, the second book source. Without a key it's skipped
    # entirely (Google's keyless quota for this API is zero).
    GOOGLE_BOOKS_API_KEY: str | None = None
    GOOGLE_BOOKS_BASE_URL: str = "https://www.googleapis.com/books/v1"
    # On: every new ISBN is looked up on Google too, in parallel, so books get
    # its extra fields (page counts, language, ratings, preview links). Off:
    # Google is only asked when Open Library fails, misses, or is slow. Each
    # lookup costs one request of Google's daily quota either way.
    GOOGLE_BOOKS_ENRICH: bool = True
    # Seconds to wait on any one book source before giving up on it. Generous,
    # because a slow Open Library is usually still a successful one; with
    # Google configured, a slow lookup is answered by Google well before this.
    BOOK_LOOKUP_TIMEOUT: float = 12.0
    # OMDb (films). The key stays on the server; film routes return 503 without it.
    OMDB_API_KEY: str | None = None
    OMDB_BASE_URL: str = "https://www.omdbapi.com/"
    # New York Times Books API (developer.nytimes.com), a feed of best
    # sellers for the swipe deck's pool. Without it the NYT job is skipped.
    NYT_API_KEY: str | None = None
    # The background jobs that grow the catalogue for the swipe deck
    # (services/jobs.py). One process runs them (a Postgres advisory lock
    # picks it). Turn off on a dev machine that shares production's OMDb key.
    BACKGROUND_JOBS: bool = True
    # OMDb requests the film harvester may spend a day, of the key's 1,000.
    HARVEST_FILMS_PER_DAY: int = 200
    # New books the Open Library harvester adds a day.
    HARVEST_BOOKS_PER_DAY: int = 200
    DATABASE_URL: str

    # Auth
    SECRET_KEY: str
    # Shared secret for the /mcp endpoint (Ask Dora agent access). If unset,
    # the MCP endpoint rejects every request.
    MCP_SECRET: str | None = None

    # Ask Dora — FlowStudio agent workflow webhook. URL is the base webhook
    # endpoint (without /trigger). If either is unset, /dora routes return 503.
    DORA_WEBHOOK_URL: str | None = None
    DORA_WEBHOOK_SECRET: str | None = None
    # Ask Dora for films (Film Taste Profiler → Film Fit Calculator).
    DORA_FILM_WEBHOOK_URL: str | None = None
    DORA_FILM_WEBHOOK_SECRET: str | None = None
    # Film list parser: pasted lists → structured titles. Without it, list
    # search falls back to one title per line.
    DORA_LIST_WEBHOOK_URL: str | None = None
    DORA_LIST_WEBHOOK_SECRET: str | None = None
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24 * 7  # 1 week

    # Google OAuth
    GOOGLE_CLIENT_ID: str | None = None
    GOOGLE_CLIENT_SECRET: str | None = None
    GOOGLE_REDIRECT_URI: str = "http://localhost:8000/auth/google/callback"
    # Where the browser lands after Google sign-in. Empty means this same
    # server (production, where FastAPI serves the web app). In dev, set it to
    # the Vite server, e.g. http://localhost:5173, so you return to the new UI.
    FRONTEND_URL: str = ""
    # The site's public address, for links that leave the browser (emails).
    # Set it in production, e.g. https://dora.you.et
    PUBLIC_URL: str = "http://localhost:8000"
    # The built web app (web/dist). When it exists, FastAPI serves it; in dev
    # you use the Vite server instead and this folder may not exist yet.
    WEB_DIST: str = str(Path(__file__).resolve().parents[2] / "web" / "dist")

    # SMTP / Email
    SMTP_TLS: bool = True
    SMTP_SSL: bool = False
    SMTP_PORT: int = 587
    SMTP_HOST: str | None = None
    SMTP_USER: str | None = None
    SMTP_PASSWORD: str | None = None
    EMAILS_FROM_EMAIL: str | None = "dora@you.et"
    EMAILS_FROM_NAME: str | None = "Dora"

    # S3-compatible object storage (Cloudflare R2 in production; any endpoint
    # that speaks the S3 API works). For R2: S3_ENDPOINT_URL is
    # https://<account id>.r2.cloudflarestorage.com and S3_REGION is "auto".
    # S3_BUCKET is private: comment photos, uploaded covers, the harvest's
    # files, served by presigned links. Photo routes return 503 without it.
    S3_ENDPOINT_URL: str | None = None
    S3_REGION: str | None = None
    S3_BUCKET: str | None = None
    S3_ACCESS_KEY: str | None = None
    S3_SECRET_KEY: str | None = None
    # Public bucket for catalogue images (book covers, film posters), copied
    # there from Open Library / Google / NYT / Amazon (services/media.py) and
    # served from MEDIA_PUBLIC_URL, a custom domain on the bucket, e.g.
    # https://media.dora.you.et. Same credentials as above. Without both,
    # images keep loading from where the providers host them.
    MEDIA_BUCKET: str | None = None
    MEDIA_PUBLIC_URL: str | None = None

    model_config = {"env_file": ".env", "env_file_encoding": "utf-8"}


settings = Settings()
