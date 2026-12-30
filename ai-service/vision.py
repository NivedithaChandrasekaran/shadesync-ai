from io import BytesIO

import cv2
import numpy as np
from PIL import Image, ImageCms, ImageOps
from skimage.color import deltaE_ciede2000, lab2rgb, rgb2lab

from inference import Models

cv2.setNumThreads(1)
TYPES = {"image/jpeg": "JPEG", "image/png": "PNG", "image/webp": "WEBP"}


class Retake(ValueError):
    pass


def decode(raw, mime):
    if not raw or len(raw) > 10 * 1024**2:
        raise Retake("Choose a photo up to 10 MB.")
    try:
        with Image.open(BytesIO(raw), formats=list(TYPES.values())) as photo:
            if photo.format != TYPES.get(mime) or getattr(photo, "is_animated", False):
                raise Retake(
                    "Choose a still JPEG, PNG or WebP with the correct file type."
                )
            if photo.width * photo.height > 20_000_000 or min(photo.size) < 128:
                raise Retake("Use a larger, clear portrait up to 20 megapixels.")
            profile = photo.info.get("icc_profile")
            image = ImageOps.exif_transpose(photo)
            if (
                image.has_transparency_data
                and image.convert("RGBA").getchannel("A").getextrema()[0] < 255
            ):
                raise Retake("Use a photograph without transparency.")
            image.thumbnail((1280, 1280), Image.Resampling.LANCZOS)
            if profile:
                image = ImageCms.profileToProfile(
                    image,
                    ImageCms.ImageCmsProfile(BytesIO(profile)),
                    ImageCms.createProfile("sRGB"),
                    outputMode="RGB",
                )
            return np.array(image.convert("RGB")), bool(profile)
    except Retake:
        raise
    except Exception:
        raise Retake(
            "Cannot read this image. Re-export it as an sRGB photograph."
        ) from None


def describe(lab):
    # Exploratory appearance bins only. Never interpret these as measured skin properties.
    light, a, b = lab
    depth = ["Deep", "Dark", "Tan", "Medium", "Light", "Fair"][
        np.searchsorted([30, 42, 54, 66, 78], light)
    ]
    hue = np.degrees(np.arctan2(b, a))
    if np.hypot(a, b) < 7 or not 5 < hue < 95:
        tone = "Uncertain"
    elif hue > 76 and a < 7:
        tone = "Olive"
    elif hue > 58:
        tone = "Warm"
    elif hue < 43:
        tone = "Cool"
    else:
        tone = "Neutral"
    return depth, tone


def representative(pixels):
    lab = rgb2lab(pixels.reshape(-1, 1, 3)).reshape(-1, 3)
    low, high = np.percentile(lab[:, 0], [12, 88])
    core = lab[(lab[:, 0] >= low) & (lab[:, 0] <= high)]
    if len(core) < 20:
        raise Retake("Move closer and use even lighting.")
    cv2.setRNGSeed(7)
    _, labels, _ = cv2.kmeans(
        core.astype(np.float32),
        3,
        None,
        (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 20, 0.05),
        3,
        cv2.KMEANS_PP_CENTERS,
    )
    return np.median(
        core[labels.ravel() == np.bincount(labels.ravel()).argmax()], axis=0
    )


class Engine:
    def __init__(self):
        self.models = Models()

    def analyze(self, rgb, profile=False):
        return self.measure(rgb, profile)[0]

    def measure(self, rgb, profile=False):
        h, w = rgb.shape[:2]
        faces = self.models.faces(rgb)
        if not faces:
            raise Retake("No clear face detected. Face the camera in daylight.")
        if len(faces) > 1:
            raise Retake("Multiple faces detected. Use a solo portrait.")
        p = faces[0]
        left, right = p[234], p[454]
        width = right[0] - left[0]
        height = p[152, 1] - p[10, 1]
        if (
            width < 110
            or height < 120
            or np.any(p.min(axis=0) < 0)
            or np.any(p.max(axis=0) >= [w, h])
        ):
            raise Retake(
                "Frame your whole face closer, including your forehead and chin."
            )
        if (
            abs(p[1, 0] - (left[0] + right[0]) / 2) > 0.14 * width
            or abs(p[33, 1] - p[263, 1]) > 0.12 * width
            or not 0.42 < (p[1, 1] - p[10, 1]) / height < 0.76
        ):
            raise Retake("Look straight at the camera and keep your head level.")
        x, y = np.floor(p.min(axis=0)).astype(int)
        u, v = np.ceil(p.max(axis=0)).astype(int)
        crop = cv2.resize(rgb[y:v, x:u], (200, 240), interpolation=cv2.INTER_AREA)
        gray = cv2.cvtColor(crop, cv2.COLOR_RGB2GRAY)
        sharp = cv2.Laplacian(gray, cv2.CV_64F).var()
        if sharp < 14:
            raise Retake(
                "The face looks blurred or smoothed. Refocus and turn off filters."
            )
        # MediaPipe SelfieMulticlass category 3 is face skin.
        mask = cv2.erode(self.models.skin_mask(rgb), np.ones((5, 5), np.uint8))
        regions = {}
        # Small interior patches below the eyes, above the brows and beside the chin.
        patches = [
            ("Forehead", p[10] * 0.55 + p[9] * 0.45, 0.115, 0.043),
            ("Left cheek", p[205] * 0.55 + p[50] * 0.45, 0.072, 0.047),
            ("Right cheek", p[425] * 0.55 + p[280] * 0.45, 0.072, 0.047),
            ("Jaw", p[172] * 0.60 + p[17] * 0.40, 0.052, 0.032),
            ("Jaw", p[397] * 0.60 + p[17] * 0.40, 0.052, 0.032),
        ]
        for name, center, rx, ry in patches:
            area = np.zeros((h, w), np.uint8)
            cv2.ellipse(
                area,
                tuple(center.astype(int)),
                (int(rx * width), int(ry * height)),
                0,
                0,
                360,
                1,
                -1,
            )
            pixels = rgb[(area & mask) > 0]
            if len(pixels) < max(40, area.sum() * 0.65):
                continue
            if np.mean((pixels.max(axis=1) >= 253) | (pixels.max(axis=1) < 22)) > 0.22:
                raise Retake(
                    "Skin detail is lost in highlights or shadows. Use soft daylight."
                )
            regions.setdefault(name, []).append(representative(pixels))
        if len(regions) < 3 or not {"Left cheek", "Right cheek"} <= regions.keys():
            raise Retake(
                "Clear hair or obstructions from both cheeks, forehead and jaw."
            )
        colors = {k: np.median(vals, axis=0) for k, vals in regions.items()}
        samples = np.array(list(colors.values()))
        lab = np.median(samples, axis=0)
        light, a, b = lab
        if light < 17 or light > 93:
            raise Retake("Exposure is too extreme. Retake in indirect daylight.")
        if a < -4 or b < 0 or a > 35 or b > 44:
            raise Retake("Possible colour cast. Turn off filters and coloured lights.")
        spread = float(np.max(deltaE_ciede2000(samples, lab[None, :])))
        if abs(colors["Left cheek"][0] - colors["Right cheek"][0]) > 13 or spread > 14:
            raise Retake(
                "Lighting or colour varies across your face. Avoid strong side lighting and makeup."
            )
        depth, tone = describe(lab)
        if (
            spread > 8
            or sum(describe(c)[1] == tone for c in samples) < len(samples) / 2
        ):
            tone = "Uncertain"
        limited = spread > 6 or len(colors) < 4 or sharp < 30
        estimate = dict(
            lab=lab.round(2).tolist(),
            rgb=np.rint(lab2rgb(lab) * 255).astype(int).tolist(),
            depth=depth,
            undertone=tone,
            regions=list(colors),
            spread=round(spread, 2),
            confidence="Limited" if limited else "Moderate",
            quality="Passed with caveats" if limited else "Passed",
            profile="Converted to sRGB" if profile else "Assumed sRGB",
            modelVersion="mp1-lab-v1",
        )
        return estimate, p, mask
