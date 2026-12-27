
import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app.database import engine
from app.routes.auth import router as auth_router
from app.routes.catalog import (
    router as catalog_router,
    uploads_router,
)
from app.routes.inventory import router as inventory_router
from app.routes.orders import router as orders_router
from app.routes.staff import router as staff_router
from app.routes.suppliers import router as suppliers_router
from app.routes.purchase_orders import router as purchase_orders_router
from app.routes.payments import router as payments_router
from app.routes.customer_addresses import router as customer_addresses_router
from app.routes.yoco import router as yoco_router


app = FastAPI(
    title="ZQ Health and Beauty API",
    description=(
        "Official ecommerce and business management API "
        "for ZQ Health and Beauty."
    ),
    version="0.8.0",
)


# Configure allowed frontend origins.
cors_origins = os.getenv(
    "CORS_ORIGINS",
    "http://localhost:5173",
)

allowed_origins = [
    origin.strip().rstrip("/")
    for origin in cors_origins.split(",")
    if origin.strip()
]


app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# Register application routes.
app.include_router(auth_router)
app.include_router(customer_addresses_router)
app.include_router(catalog_router)
app.include_router(uploads_router)
app.include_router(inventory_router)
app.include_router(orders_router)
app.include_router(staff_router)
app.include_router(suppliers_router)
app.include_router(purchase_orders_router)
app.include_router(payments_router)
app.include_router(yoco_router)


@app.get("/")
def home():
    return {
        "application": "ZQ Health and Beauty",
        "status": "operational",
        "version": "0.8.0",
    }


@app.get("/api/health")
def health():
    return {
        "status": "healthy",
        "application": "ZQ Health and Beauty",
        "backend": "running",
    }


@app.get("/api/health/database")
def database_health():
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))

        return {
            "status": "healthy",
            "database": "PostgreSQL",
            "database_name": engine.url.database,
            "connection": "successful",
        }

    except Exception:
        return JSONResponse(
            status_code=503,
            content={
                "status": "unhealthy",
                "database": "PostgreSQL",
                "connection": "failed",
                "message": (
                    "Database connection could not be established."
                ),
            },
        )
