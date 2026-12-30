import socket
from io import BytesIO

import pytest

from offline import isolate

isolate()
import cv2
import numpy as np
from PIL import Image
from skimage.data import astronaut

from vision import Engine, Retake, decode, describe


@pytest.fixture(scope="module")
def engine():
    return Engine()


photo = cv2.resize(astronaut()[:255, 90:350], (520, 510))


def test_isolation():
    with pytest.raises(PermissionError):
        socket.socket()


@pytest.mark.parametrize("fmt", ["JPEG", "PNG", "WEBP"])
def test_solo(engine, fmt):
    b = BytesIO()
    Image.fromarray(photo).save(b, format=fmt, quality=95)
    output = engine.analyze(*decode(b.getvalue(), "image/" + fmt.lower()))
    assert len(output["regions"]) >= 3
    assert 68 < output["lab"][0] < 90
    assert output["confidence"] in ["Moderate", "Limited"]
    assert "photo" not in output


@pytest.mark.parametrize(
    "image",
    [
        np.zeros_like(photo),
        np.tile(photo, (1, 2, 1)),
        cv2.GaussianBlur(photo, (55, 55), 12),
        photo // 15,
        np.minimum(photo.astype(float) * [1, 0.25, 0.23], 255).astype("uint8"),
    ],
)
def test_retake(engine, image):
    with pytest.raises(Retake):
        engine.analyze(image)


def test_bad():
    with pytest.raises(Retake):
        decode(b"bad", "image/png")
    buf = BytesIO()
    Image.fromarray(photo).save(buf, format="PNG")
    with pytest.raises(Retake):
        decode(buf.getvalue(), "image/jpeg")
    assert describe([50, 12, 19])[0] != describe([80, 12, 19])[0]
    assert describe([50, 12, 19])[1] != describe([50, 19, 12])[1]


def test_rotated_profile():
    from PIL import ImageCms

    exif = Image.Exif()
    exif[274] = 6
    b = BytesIO()
    profile = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
    Image.fromarray(photo).save(b, format="JPEG", exif=exif, icc_profile=profile)
    rgb, tagged = decode(b.getvalue(), "image/jpeg")
    assert tagged and rgb.shape[:2] == photo.shape[:2][::-1]


def test_animation():
    b = BytesIO()
    Image.fromarray(photo).save(
        b, format="PNG", save_all=True, append_images=[Image.fromarray(photo // 2)]
    )
    with pytest.raises(Retake):
        decode(b.getvalue(), "image/png")


def test_off_axis(engine):
    from pathlib import Path

    sample = Path(__file__).parent.parent / "frontend/public/portrait.webp"
    with pytest.raises(Retake, match="straight"):
        engine.analyze(*decode(sample.read_bytes(), "image/webp"))


def test_preview(engine):
    from render import coverage_mask, render, FEATURES

    original = photo.copy()
    _, points, skin = engine.measure(photo)
    mask = coverage_mask(points, skin)
    assert np.all(mask[skin == 0] == 0)
    for feature in FEATURES:
        x, y = np.rint(points[feature].mean(axis=0)).astype(int)
        assert mask[y, x] == 0

    def frame(coverage, target=(60, 15, 25)):
        png = render(engine, photo, False, target, coverage)
        image = Image.open(BytesIO(png))
        assert image.format == "PNG" and not image.getexif()
        return np.array(image)

    full = frame(1)
    assert np.array_equal(frame(0), original)
    assert np.array_equal(full[mask == 0], original[mask == 0])
    assert np.array_equal(original, photo)
    core = cv2.erode(mask, np.ones((3, 3), np.uint8)) >= 1
    assert core.sum() > 1000

    def difference(im):
        return np.abs(im[core].astype(float) - original[core]).mean()

    assert difference(full) > difference(frame(0.35)) > 1
    assert not np.array_equal(full, frame(1, (78, 8, 14)))
    assert np.array_equal(full, frame(1))

    def detail(img):
        gray = img.astype(float) @ np.array([0.299, 0.587, 0.114])
        return cv2.Laplacian(gray, cv2.CV_64F)[core]

    assert np.corrcoef(detail(original), detail(full))[0, 1] > 0.95
