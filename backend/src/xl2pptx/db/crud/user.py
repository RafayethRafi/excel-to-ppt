"""CRUD for user accounts (`users`).

Methods take `db: AsyncSession` and DO NOT commit — the caller (endpoint
dependency) owns the transaction.
"""

import uuid
from typing import Optional, Sequence

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from xl2pptx.db.models.user import User


class CRUDUser:
    async def get_by_username(self, db: AsyncSession, username: str) -> Optional[User]:
        result = await db.execute(select(User).where(User.username == username))
        return result.scalar_one_or_none()

    async def list_all(self, db: AsyncSession) -> Sequence[User]:
        result = await db.execute(select(User).where(User.is_active).order_by(User.username))
        return result.scalars().all()

    async def get_by_email(self, db: AsyncSession, email: str) -> Optional[User]:
        result = await db.execute(select(User).where(User.email == email))
        return result.scalar_one_or_none()

    async def get_by_id(self, db: AsyncSession, user_id: uuid.UUID) -> Optional[User]:
        result = await db.execute(select(User).where(User.id == user_id))
        return result.scalar_one_or_none()

    async def create(
        self, db: AsyncSession, username: str, email: str, hashed_password: str
    ) -> User:
        user = User(username=username, email=email, hashed_password=hashed_password)
        db.add(user)
        await db.flush()
        return user


crud_user = CRUDUser()
