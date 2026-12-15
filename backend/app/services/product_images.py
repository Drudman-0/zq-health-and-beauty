
from io import BytesIO
from pathlib import Path
from uuid import uuid4

from fastapi import HTTPException, UploadFile, status
from PIL import Image, ImageOps, UnidentifiedImageError


# =====================================================
# CONFIGURATION
# =====================================================

BASE_DIR = Path(__file__).resolve().parents[2]

UPLOAD_DIR = BASE_DIR / "uploads" / "products"

MAX_IMAGE_SIZE = 5 * 1024 * 1024

ALLOWED_FORMATS = {
    "JPEG",
    "PNG",
    "WEBP",
}

MAX_IMAGE_DIMENSION = 6000

WEBP_QUALITY = 85


# =====================================================
# IMAGE UPLOAD SERVICE
# =====================================================

async def save_product_image(upload: UploadFile) -> str:
    """
    Validate an uploaded image, convert it to WebP,
    and save it using a unique filename.

    Returns the public API URL for the saved image.
    """

    contents = await upload.read(MAX_IMAGE_SIZE + 1)

    if not contents:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The uploaded image is empty.",
        )

    if len(contents) > MAX_IMAGE_SIZE:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Image size cannot exceed 5 MB.",
        )

    try:
        with Image.open(BytesIO(contents)) as image:
            image.verify()

        with Image.open(BytesIO(contents)) as image:
            if image.format not in ALLOWED_FORMATS:
                raise HTTPException(
                    status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                    detail="Only JPEG, PNG and WebP images are supported.",
                )

            if (
                image.width > MAX_IMAGE_DIMENSION
                or image.height > MAX_IMAGE_DIMENSION
            ):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Image dimensions cannot exceed 6000 × 6000 pixels.",
                )

            image = ImageOps.exif_transpose(image)
            image.load()

            if image.mode in {"RGBA", "LA"} or (
                image.mode == "P" and "transparency" in image.info
            ):
                image = image.convert("RGBA")
            else:
                image = image.convert("RGB")

            output = BytesIO()

            image.save(
                output,
                format="WEBP",
                quality=WEBP_QUALITY,
                method=6,
            )

            output.seek(0)

    except HTTPException:
        raise

    except (
        UnidentifiedImageError,
        OSError,
        ValueError,
        Image.DecompressionBombError,
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The uploaded file is not a valid supported image.",
        )

    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

    filename = f"{uuid4().hex}.webp"
    destination = UPLOAD_DIR / filename

    try:
        destination.write_bytes(output.getvalue())
    except OSError:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="The image could not be saved.",
        )

    return f"/api/uploads/products/{filename}"


# =====================================================
# IMAGE DELETION SERVICE
# =====================================================

def delete_product_image(image_url: str | None) -> None:
    """
    Delete an image only when its URL points to the
    application's own product upload directory.
    """

    if not image_url:
        return

    prefix = "/api/uploads/products/"

    if not image_url.startswith(prefix):
        return

    filename = image_url[len(prefix):]

    if (
        not filename
        or "/" in filename
        or "\\" in filename
        or not filename.endswith(".webp")
    ):
        return

    destination = (UPLOAD_DIR / filename).resolve()

    if destination.parent != UPLOAD_DIR.resolve():
        return

    try:
        destination.unlink(missing_ok=True)
    except OSError:
        pass
