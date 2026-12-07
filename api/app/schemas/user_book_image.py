"""
Pydantic schemas for UserBookImage — comment photo upload API.
"""

from uuid import UUID

from pydantic import BaseModel


class ImagePresignRequest(BaseModel):
    content_type: str
    byte_size: int


class PresignBatchRequest(BaseModel):
    files: list[ImagePresignRequest]


class PresignedUpload(BaseModel):
    image_id: UUID
    key: str
    # Send the file as the body of this request, with these headers.
    upload_url: str
    method: str = "PUT"
    headers: dict[str, str] = {}


class PresignedCoverUpload(BaseModel):
    """Same presigned upload, minus the image row — a manual book's cover is
    uploaded before the book exists, so there's nothing to reference yet."""

    key: str
    upload_url: str
    method: str = "PUT"
    headers: dict[str, str] = {}


class UserBookImageRead(BaseModel):
    id: UUID
    url: str
    position: int

    model_config = {"from_attributes": True}
