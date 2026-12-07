"""
S3-compatible object storage (Cloudflare R2 in production).

Two buckets: a private one (comment photos, uploaded covers, the harvest's
files), read through presigned GETs; and a public one for catalogue images
(services/media.py), read straight from its custom domain.

Clients upload straight to the private bucket with a presigned PUT whose
signature pins the content type and the exact byte size they declared (R2
doesn't take browser POST-policy uploads); the backend never sees the bytes.
Works against any S3-compatible endpoint since the endpoint is configurable
and addressing is path-style.
"""

import uuid
from functools import lru_cache

import boto3
from botocore.client import Config as BotoConfig
from botocore.exceptions import ClientError
from fastapi import HTTPException

from app.config import settings

ALLOWED_CONTENT_TYPES = {"image/jpeg", "image/png", "image/webp", "image/heic"}
MAX_BYTES = 10 * 1024 * 1024  # 10MB
MAX_IMAGES_PER_BOOK = 6
PRESIGN_EXPIRY_SECONDS = 300
# Read URLs are embedded in server-rendered pages, so they need to outlive a
# normal browsing session — the bucket isn't public-read, so every <img src>
# has to be a presigned GET.
GET_PRESIGN_EXPIRY_SECONDS = 3600


def storage_configured() -> bool:
    return bool(
        settings.S3_ENDPOINT_URL
        and settings.S3_BUCKET
        and settings.S3_ACCESS_KEY
        and settings.S3_SECRET_KEY
    )


def require_storage_configured() -> None:
    if not storage_configured():
        raise HTTPException(status_code=503, detail="Photo storage is not configured")


@lru_cache
def _client():
    return boto3.client(
        "s3",
        endpoint_url=settings.S3_ENDPOINT_URL,
        region_name=settings.S3_REGION,
        aws_access_key_id=settings.S3_ACCESS_KEY,
        aws_secret_access_key=settings.S3_SECRET_KEY,
        config=BotoConfig(signature_version="s3v4", s3={"addressing_style": "path"}),
    )


def _ext(content_type: str) -> str:
    return {
        "image/jpeg": "jpg", "image/png": "png",
        "image/webp": "webp", "image/heic": "heic",
    }.get(content_type, "bin")


def new_key(content_type: str) -> str:
    return f"comment-photos/{uuid.uuid4()}.{_ext(content_type)}"


def new_cover_key(user_id, content_type: str) -> str:
    """Key for a manually-uploaded book cover.

    The uploader's id is in the path so the create endpoint can verify the key
    it's handed was issued to *this* user — the cover is uploaded before the
    book row exists, so there's no other record to check ownership against.
    """
    return f"book-covers/{user_id}/{uuid.uuid4()}.{_ext(content_type)}"


def is_own_cover_key(key: str, user_id) -> bool:
    return key.startswith(f"book-covers/{user_id}/")


def presign_put(key: str, content_type: str, byte_size: int) -> dict:
    """Presigned PUT for one upload. Content-Type and Content-Length are part
    of the signature, so the upload must be exactly the declared type and size
    (the caller has already checked that size against MAX_BYTES). Returns
    {"url", "method", "headers"}: what the client sends."""
    url = _client().generate_presigned_url(
        "put_object",
        Params={"Bucket": settings.S3_BUCKET, "Key": key, "ContentType": content_type, "ContentLength": byte_size},
        ExpiresIn=PRESIGN_EXPIRY_SECONDS,
    )
    return {"url": url, "method": "PUT", "headers": {"Content-Type": content_type}}


def head_object(key: str) -> dict | None:
    try:
        return _client().head_object(Bucket=settings.S3_BUCKET, Key=key)
    except ClientError:
        return None


def delete_object(key: str) -> None:
    _client().delete_object(Bucket=settings.S3_BUCKET, Key=key)


def get_bytes(key: str) -> bytes | None:
    try:
        return _client().get_object(Bucket=settings.S3_BUCKET, Key=key)["Body"].read()
    except ClientError:
        return None


def put_bytes(key: str, data: bytes, content_type: str) -> None:
    _client().put_object(Bucket=settings.S3_BUCKET, Key=key, Body=data, ContentType=content_type)


def presigned_get_url(key: str, expires_in: int = GET_PRESIGN_EXPIRY_SECONDS) -> str:
    return _client().generate_presigned_url(
        "get_object",
        Params={"Bucket": settings.S3_BUCKET, "Key": key},
        ExpiresIn=expires_in,
    )


# ── The public media bucket ──────────────────────────────────────────────────


def media_configured() -> bool:
    return storage_configured() and bool(settings.MEDIA_BUCKET and settings.MEDIA_PUBLIC_URL)


def media_url(key: str) -> str:
    return settings.MEDIA_PUBLIC_URL.rstrip("/") + "/" + key


def is_media_url(url: str | None) -> bool:
    return bool(url and settings.MEDIA_PUBLIC_URL and url.startswith(settings.MEDIA_PUBLIC_URL.rstrip("/") + "/"))


def put_media(key: str, data: bytes, content_type: str) -> str:
    """Store a public image under a key that changes with its content (so it
    can be cached for good) and return its public URL."""
    _client().put_object(
        Bucket=settings.MEDIA_BUCKET, Key=key, Body=data, ContentType=content_type,
        CacheControl="public, max-age=31536000, immutable",
    )
    return media_url(key)


def cors_rules(origins: list[str]) -> dict:
    """Browser access: PUT uploads to the private bucket, and reading media
    into a canvas (the deck's cover tint, lib/tone.ts) from the public one."""
    return {"CORSRules": [{
        "AllowedOrigins": origins, "AllowedMethods": ["GET", "HEAD", "PUT"],
        "AllowedHeaders": ["*"], "ExposeHeaders": ["ETag"], "MaxAgeSeconds": 86400,
    }]}


def set_cors(bucket: str, origins: list[str]) -> None:
    _client().put_bucket_cors(Bucket=bucket, CORSConfiguration=cors_rules(origins))
