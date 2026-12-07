"""add_media_columns

Where our copy of each book cover and film poster lives in the public media
bucket (services/media.py), and the provider URL it was copied from, so a
provider changing its image is noticed and copied again.

Revision ID: a3b4c5d6e7f8
Revises: f2a3b4c5d6e7
Create Date: 2026-12-07 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = 'a3b4c5d6e7f8'
down_revision: Union[str, Sequence[str], None] = 'f2a3b4c5d6e7'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    for t in ('books', 'films'):
        op.add_column(t, sa.Column('media', postgresql.JSONB(), nullable=False, server_default='{}'))


def downgrade() -> None:
    for t in ('books', 'films'):
        op.drop_column(t, 'media')
