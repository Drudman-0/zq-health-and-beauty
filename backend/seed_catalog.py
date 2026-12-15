
from decimal import Decimal

from sqlalchemy import select

from app.database import SessionLocal
from app.models.catalog import Category, Brand, Product


CATEGORIES = [
    {
        "name": "Skincare",
        "slug": "skincare",
        "description": "Facial skincare and everyday skin essentials.",
    },
    {
        "name": "Haircare",
        "slug": "haircare",
        "description": "Hair cleansing, conditioning and styling products.",
    },
    {
        "name": "Body Care",
        "slug": "body-care",
        "description": "Body lotions, washes and personal care.",
    },
    {
        "name": "Fragrances",
        "slug": "fragrances",
        "description": "Fragrances and scented products.",
    },
    {
        "name": "Makeup",
        "slug": "makeup",
        "description": "Beauty and makeup essentials.",
    },
    {
        "name": "Wellness",
        "slug": "wellness",
        "description": "Everyday personal wellness essentials.",
    },
]

BRAND = {
    "name": "ZQ Demo Collection",
    "slug": "zq-demo-collection",
    "description": "Demonstration brand for testing the ZQ catalogue.",
}

PRODUCTS = [
    {
        "sku": "ZQ-DEMO-SKIN-001",
        "name": "Daily Hydrating Face Moisturiser",
        "slug": "daily-hydrating-face-moisturiser",
        "description": "A demonstration daily facial moisturiser.",
        "price": Decimal("149.99"),
        "category": "skincare",
        "featured": True,
    },
    {
        "sku": "ZQ-DEMO-SKIN-002",
        "name": "Gentle Facial Cleanser",
        "slug": "gentle-facial-cleanser",
        "description": "A demonstration gentle facial cleanser.",
        "price": Decimal("119.99"),
        "category": "skincare",
        "featured": True,
    },
    {
        "sku": "ZQ-DEMO-HAIR-001",
        "name": "Nourishing Hair Conditioner",
        "slug": "nourishing-hair-conditioner",
        "description": "A demonstration nourishing hair conditioner.",
        "price": Decimal("99.99"),
        "category": "haircare",
        "featured": False,
    },
    {
        "sku": "ZQ-DEMO-BODY-001",
        "name": "Daily Body Lotion",
        "slug": "daily-body-lotion",
        "description": "A demonstration everyday body lotion.",
        "price": Decimal("129.99"),
        "category": "body-care",
        "featured": True,
    },
    {
        "sku": "ZQ-DEMO-FRAG-001",
        "name": "Signature Fragrance",
        "slug": "signature-fragrance",
        "description": "A demonstration fragrance product.",
        "price": Decimal("249.99"),
        "category": "fragrances",
        "featured": False,
    },
    {
        "sku": "ZQ-DEMO-MAKEUP-001",
        "name": "Everyday Beauty Foundation",
        "slug": "everyday-beauty-foundation",
        "description": "A demonstration makeup product.",
        "price": Decimal("189.99"),
        "category": "makeup",
        "featured": False,
    },
]


def seed_catalog():
    with SessionLocal() as db:
        categories_by_slug = {}

        for item in CATEGORIES:
            category = db.scalar(
                select(Category).where(Category.slug == item["slug"])
            )

            if category is None:
                category = Category(**item)
                db.add(category)
                db.flush()
                print(f"Created category: {item['name']}")
            else:
                print(f"Category already exists: {item['name']}")

            categories_by_slug[item["slug"]] = category

        brand = db.scalar(
            select(Brand).where(Brand.slug == BRAND["slug"])
        )

        if brand is None:
            brand = Brand(**BRAND)
            db.add(brand)
            db.flush()
            print(f"Created brand: {BRAND['name']}")
        else:
            print(f"Brand already exists: {BRAND['name']}")

        for item in PRODUCTS:
            existing = db.scalar(
                select(Product).where(
                    (Product.sku == item["sku"])
                    | (Product.slug == item["slug"])
                )
            )

            if existing is not None:
                print(f"Product already exists: {item['name']}")
                continue

            product = Product(
                sku=item["sku"],
                name=item["name"],
                slug=item["slug"],
                description=item["description"],
                price=item["price"],
                currency_code="ZAR",
                category_id=categories_by_slug[item["category"]].id,
                brand_id=brand.id,
                is_active=True,
                is_featured=item["featured"],
                track_inventory=False,
            )

            db.add(product)
            print(f"Created product: {item['name']}")

        db.commit()

        category_count = db.scalar(
            select(__import__("sqlalchemy").func.count()).select_from(Category)
        )
        brand_count = db.scalar(
            select(__import__("sqlalchemy").func.count()).select_from(Brand)
        )
        product_count = db.scalar(
            select(__import__("sqlalchemy").func.count()).select_from(Product)
        )

        print("\nCatalogue seeding completed.")
        print(f"Total categories: {category_count}")
        print(f"Total brands: {brand_count}")
        print(f"Total products: {product_count}")


if __name__ == "__main__":
    seed_catalog()
