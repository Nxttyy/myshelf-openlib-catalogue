"""
One-time move of the private bucket from the old storage provider to the
one configured now (Cloudflare R2): every object, same keys, same content
types. Then sets CORS on the new private bucket (browser uploads) and on the
media bucket (the deck reads cover colours into a canvas).

Usage (from api/, with the venv active, .env already pointing S3_* at R2):

    python -m scripts.move_bucket \\
        --from-endpoint https://old-provider.example \\
        --from-bucket old-bucket --from-key KEY --from-secret SECRET [--from-region REGION]

    python -m scripts.move_bucket ... --dry-run    # list what would be copied
    python -m scripts.move_bucket --cors-only       # just (re)set CORS

Safe to run again: objects already in the new bucket at the same size are
skipped. Switch the running app's .env to R2 (and restart it) after the
copy, then run once more to pick up anything uploaded in between.
"""

import argparse

import boto3
from botocore.client import Config as BotoConfig
from botocore.exceptions import ClientError

from app.config import settings
from app.services import storage


def cors_origins() -> list[str]:
    return sorted({o.rstrip("/") for o in (settings.PUBLIC_URL, settings.FRONTEND_URL, "http://localhost:5173") if o})


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--from-endpoint")
    ap.add_argument("--from-bucket")
    ap.add_argument("--from-key")
    ap.add_argument("--from-secret")
    ap.add_argument("--from-region")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--cors-only", action="store_true")
    args = ap.parse_args()
    if not storage.storage_configured():
        raise SystemExit("Point S3_* in .env at the new bucket first.")

    if not args.cors_only:
        if not all((args.from_endpoint, args.from_bucket, args.from_key, args.from_secret)):
            raise SystemExit("--from-endpoint, --from-bucket, --from-key and --from-secret are required.")
        old = boto3.client(
            "s3", endpoint_url=args.from_endpoint, region_name=args.from_region,
            aws_access_key_id=args.from_key, aws_secret_access_key=args.from_secret,
            config=BotoConfig(signature_version="s3v4", s3={"addressing_style": "path"}),
        )
        new = storage._client()
        copied = skipped = 0
        for page in old.get_paginator("list_objects_v2").paginate(Bucket=args.from_bucket):
            for obj in page.get("Contents", []):
                key, size = obj["Key"], obj["Size"]
                try:
                    if new.head_object(Bucket=settings.S3_BUCKET, Key=key)["ContentLength"] == size:
                        skipped += 1
                        continue
                except ClientError:
                    pass
                if args.dry_run:
                    print("would copy", key, size)
                    copied += 1
                    continue
                got = old.get_object(Bucket=args.from_bucket, Key=key)
                extra = {k: got[k] for k in ("ContentType", "CacheControl") if got.get(k)}
                new.put_object(Bucket=settings.S3_BUCKET, Key=key, Body=got["Body"].read(), **extra)
                copied += 1
                if copied % 50 == 0:
                    print(f"{copied} copied…", flush=True)
        print(f"{'would copy' if args.dry_run else 'copied'} {copied}, already there {skipped}")

    if not args.dry_run:
        origins = cors_origins()
        for bucket in filter(None, (settings.S3_BUCKET, settings.MEDIA_BUCKET)):
            try:
                storage.set_cors(bucket, origins)
                print(f"CORS on {bucket}: {', '.join(origins)}")
            except ClientError as exc:
                print(f"Couldn't set CORS on {bucket} ({exc.response['Error'].get('Code')}): add a rule in the "
                      f"provider's dashboard allowing GET, HEAD and PUT from {', '.join(origins)}")


if __name__ == "__main__":
    main()
