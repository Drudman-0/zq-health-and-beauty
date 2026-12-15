
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class InventoryLocationCreate(BaseModel):
    code: str = Field(min_length=2, max_length=50)
    name: str = Field(min_length=2, max_length=150)
    channel: str = Field(pattern="^(physical_store|online_store)$")


class InventoryLocationResponse(BaseModel):
    id: int
    code: str
    name: str
    channel: str
    is_active: bool
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class InventoryLevelCreate(BaseModel):
    product_id: int = Field(gt=0)
    location_id: int = Field(gt=0)
    quantity_on_hand: int = Field(ge=0)
    reorder_level: int = Field(default=5, ge=0)
    reason: str = Field(min_length=3, max_length=500)


class InventoryAdjustment(BaseModel):
    quantity_change: int
    reorder_level: int | None = Field(default=None, ge=0)
    reason: str = Field(min_length=3, max_length=500)


class InventoryReservation(BaseModel):
    quantity: int = Field(gt=0)
    reason: str = Field(min_length=3, max_length=500)


class InventoryLevelResponse(BaseModel):
    id: int
    product_id: int
    location_id: int
    quantity_on_hand: int
    reserved_quantity: int
    reorder_level: int
    updated_at: datetime
    available_quantity: int

    model_config = ConfigDict(from_attributes=True)


class InventoryMovementResponse(BaseModel):
    id: int
    inventory_id: int
    product_id: int
    location_id: int
    performed_by_user_id: int
    movement_type: str
    quantity_change: int
    reserved_quantity_change: int
    quantity_before: int
    quantity_after: int
    reserved_before: int
    reserved_after: int
    reason: str
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)

    
class InventoryTransferCreate(BaseModel):
    product_id: int = Field(gt=0)
    source_location_id: int = Field(gt=0)
    destination_location_id: int = Field(gt=0)
    quantity: int = Field(gt=0)
    reason: str = Field(min_length=3, max_length=400)


class InventoryTransferResponse(BaseModel):
    transfer_reference: str
    source_inventory: InventoryLevelResponse
    destination_inventory: InventoryLevelResponse
