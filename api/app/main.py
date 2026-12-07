"""
Dora — FastAPI application entry point.
"""

import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.staticfiles import StaticFiles
from starlette.middleware.gzip import GZipMiddleware
from starlette.middleware.sessions import SessionMiddleware

from app.config import settings
from app.mcp_server import mcp, rest_router, secured_mcp_app
from app.routers import auth, book, companions, dora, film, lists, og, pages, picks, scan, web
from app.services import jobs
from app.spa import mount_web_app

# Import models so SQLModel metadata registers all tables
import app.models  # noqa: F401


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Startup / shutdown lifecycle."""
    # In the background, so a slow link to Google never delays startup.
    warm = asyncio.create_task(auth.warm_google_oauth())
    # Growing the swipe deck's catalogue (services/jobs.py, harvest.py).
    background = jobs.start()
    async with mcp.session_manager.run():
        yield
    warm.cancel()
    if background:
        background.cancel()


app = FastAPI(
    title=settings.APP_NAME,
    description="Look up books by ISBN via Open Library and get cleaned metadata.",
    version="0.1.0",
    lifespan=lifespan,
)

# Compresses the web app's JS/CSS and the API's JSON.
app.add_middleware(GZipMiddleware, minimum_size=500)

app.add_middleware(
    SessionMiddleware,
    secret_key=settings.SECRET_KEY,
    same_site="lax",
    https_only=False,
    max_age=3600,
)


@app.middleware("http")
async def add_static_cache_headers(request: Request, call_next):
    """Cache-forever for files whose URL changes when their content does:
    the web app's hashed /assets/*, and /static/* (versioned via `?v=`, see
    pages.py's `static_version`)."""
    response = await call_next(request)
    if request.url.path.startswith(("/static/", "/assets/")):
        response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
    return response


app.mount("/static", StaticFiles(directory="app/static"), name="static")
# Images for the email templates, at the {{ site_url }}/email/ paths they use.
app.mount("/email", StaticFiles(directory="app/static/email"), name="email")

class _McpSlash:
    """The MCP app answers at /mcp/; without this, a client configured with
    plain /mcp falls through to the web app's catch-all and gets a 405."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http" and scope["path"] == "/mcp":
            scope = {**scope, "path": "/mcp/", "raw_path": b"/mcp/"}
        await self.app(scope, receive, send)


app.add_middleware(_McpSlash)
app.mount("/mcp", secured_mcp_app())
app.include_router(rest_router)

app.include_router(pages.router)
# before book.router: web.py's /books/recent etc. would otherwise match /books/{book_id}
app.include_router(web.router)
app.include_router(book.router)
app.include_router(film.router)
app.include_router(film.profiles_router)
app.include_router(auth.router)
app.include_router(scan.router)
app.include_router(dora.router)
app.include_router(companions.router)
app.include_router(lists.router)
app.include_router(picks.router)
app.include_router(og.router)


@app.get("/health", tags=["Health"])
async def health():
    return {"status": "ok"}


# Last: the web app's catch-all must come after every API route.
mount_web_app(app)
