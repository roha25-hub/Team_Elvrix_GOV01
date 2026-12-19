import base64
import io

import pytest
from PIL import Image

from app.services.media import InvalidImage, clean_image, decode_data_url, hamming


def data_url(fmt: str = "PNG", size=(800, 600), color=(200, 30, 30)) -> str:
    buffer = io.BytesIO()
    Image.new("RGB", size, color).save(buffer, format=fmt)
    mime = {"PNG": "png", "JPEG": "jpeg", "WEBP": "webp"}[fmt]
    return f"data:image/{mime};base64," + base64.b64encode(buffer.getvalue()).decode()


@pytest.mark.parametrize("fmt", ["PNG", "JPEG", "WEBP"])
def test_images_are_reencoded_as_jpeg(fmt):
    image = clean_image(decode_data_url(data_url(fmt)))
    assert image.data.startswith(b"\xff\xd8\xff")
    assert len(image.phash) == 16


def test_large_images_are_downscaled():
    image = clean_image(decode_data_url(data_url(size=(3000, 1500))))
    assert max(image.width, image.height) == 1200


def test_non_image_disguised_as_image_is_rejected():
    fake = "data:image/png;base64," + base64.b64encode(b"<?php echo 'hi'; ?>").decode()
    with pytest.raises(InvalidImage):
        decode_data_url(fake)


def test_svg_and_other_types_rejected():
    with pytest.raises(InvalidImage):
        decode_data_url("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=")


def test_same_photo_has_matching_hash_different_photo_does_not():
    a = clean_image(decode_data_url(data_url(color=(10, 10, 10))))
    buffer = io.BytesIO()
    # dHash compares horizontal neighbours, so use a gradient that darkens left-to-right
    gradient = Image.linear_gradient("L").rotate(-90).convert("RGB").resize((800, 600))
    gradient.save(buffer, format="PNG")
    b = clean_image(decode_data_url("data:image/png;base64," + base64.b64encode(buffer.getvalue()).decode()))
    assert hamming(a.phash, a.phash) == 0
    assert hamming(a.phash, b.phash) > 5
