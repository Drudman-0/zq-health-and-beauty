
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field


StaffRole = Literal[
    "manager",
    "inventory_staff",
    "sales_staff",
]

StaffAccountStatus = Literal[
    "active",
    "suspended",
    "disabled",
]


class StaffCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: EmailStr
    password: str = Field(min_length=12, max_length=128)
    role: StaffRole


class StaffUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: StaffRole | None = None
    account_status: StaffAccountStatus | None = None


class StaffResponse(BaseModel):
    id: int
    email: EmailStr
    role: str
    account_status: str
    is_email_verified: bool

    model_config = ConfigDict(from_attributes=True)
