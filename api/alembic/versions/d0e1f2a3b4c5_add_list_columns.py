"""add_list_columns

Watchlist (films) and wishlist (books) live on the shelf tables as an
attribute: listed is NULL for the library, "want" for something saved but
not yours yet, "mark" for something yours that you bookmarked. listed_at
orders the lists, newest first.

Revision ID: d0e1f2a3b4c5
Revises: c9d0e1f2a3b4
Create Date: 2026-12-07 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'd0e1f2a3b4c5'
down_revision: Union[str, Sequence[str], None] = 'c9d0e1f2a3b4'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLES = ('user_books', 'user_films')


def upgrade() -> None:
    for t in TABLES:
        op.add_column(t, sa.Column('listed', sa.String(), nullable=True))
        op.add_column(t, sa.Column('listed_at', sa.DateTime(), nullable=True))
        op.create_check_constraint(f'ck_{t}_listed', t, "listed IS NULL OR listed IN ('want', 'mark')")


def downgrade() -> None:
    for t in TABLES:
        op.drop_constraint(f'ck_{t}_listed', t, type_='check')
        op.drop_column(t, 'listed_at')
        op.drop_column(t, 'listed')
