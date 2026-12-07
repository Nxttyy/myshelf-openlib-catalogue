"""add_book_genres

A few broad genres per book, read off its subjects (services/genres.py), so
the swipe deck can match books on a small shared vocabulary rather than
Open Library's thousands of free-text subjects. NULL = not worked out yet;
the background jobs fill those in.

Revision ID: f2a3b4c5d6e7
Revises: e1f2a3b4c5d6
Create Date: 2026-12-07 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = 'f2a3b4c5d6e7'
down_revision: Union[str, Sequence[str], None] = 'e1f2a3b4c5d6'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('books', sa.Column('genres', postgresql.JSONB(), nullable=True))


def downgrade() -> None:
    op.drop_column('books', 'genres')
