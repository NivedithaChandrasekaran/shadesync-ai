"""Landmark-constrained, texture-preserving simulation in D65 Lab."""

from io import BytesIO
import cv2
import numpy as np
from PIL import Image
from vision import Retake

# Indices from the face mesh topology. Holes are expanded before feathering.
OVAL = [
    10,
    338,
    297,
    332,
    284,
    251,
    389,
    356,
    454,
    323,
    361,
    288,
    397,
    365,
    379,
    378,
    400,
    377,
    152,
    148,
    176,
    149,
    150,
    136,
    172,
    58,
    132,
    93,
    234,
    127,
    162,
    21,
    54,
    103,
    67,
    109,
]
FEATURES = [
    [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246],
    [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466],
    [70, 63, 105, 66, 107, 55, 65, 52, 53, 46],
    [336, 296, 334, 293, 300, 276, 283, 282, 295, 285],
    [
        61,
        146,
        91,
        181,
        84,
        17,
        314,
        405,
        321,
        375,
        291,
        409,
        270,
        269,
        267,
        0,
        37,
        39,
        40,
        185,
    ],
    [98, 97, 2, 326, 327, 294, 278, 4, 48, 64],
]


def coverage_mask(points, skin):
    mesh = np.rint(points).astype(np.int32)
    width = float(points[454, 0] - points[234, 0])
    oval = np.zeros_like(skin)
    cv2.fillPoly(oval, [mesh[OVAL]], 1)
    holes = np.zeros_like(skin)
    for feature in FEATURES:
        cv2.fillPoly(holes, [mesh[feature]], 1)
    pad = max(2, round(width * 0.015))
    holes = cv2.dilate(
        holes, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * pad + 1, 2 * pad + 1))
    )
    allowed = skin & oval & (1 - holes)
    if allowed.sum() < 0.25 * oval.sum():
        raise Retake(
            "Too little visible skin. Clear hair and accessories from your face."
        )
    # Taper inward only. A blurred mask would spill onto eyes, hair and lips.
    distance = cv2.distanceTransform(allowed, cv2.DIST_L2, 5)
    t = np.clip((distance - 0.5) / max(3, width * 0.045), 0, 1)
    return t * t * (3 - 2 * t)


def apply_colour(rgb, alpha, baseline, target, coverage):
    if coverage == 0:
        return rgb.copy()
    x, y, w, h = cv2.boundingRect((alpha > 0).astype(np.uint8))
    region = np.s_[y : y + h, x : x + w]
    lab = cv2.cvtColor(rgb[region].astype(np.float32) / 255, cv2.COLOR_RGB2LAB)
    base = cv2.GaussianBlur(lab, (0, 0), max(1.5, w * 0.018))
    delta = np.clip(np.array(target) - baseline, [-24, -22, -22], [24, 22, 22]).astype(
        np.float32
    )
    # Reduce influence at deep shadows, highlights and dark occlusions.
    light = base[:, :, 0]
    mid = np.clip((light - 5) / 18, 0, 1) * np.clip((99 - light) / 15, 0, 1)
    mid *= np.clip((light - baseline[0] + 32) / 20, 0, 1)
    weight = (coverage * alpha[region] * mid)[:, :, None]
    shift = delta * np.array([0.57, 0.83, 0.83], dtype=np.float32)
    # Gently even broad chroma variation while preserving high-frequency detail.
    adjustment = np.clip(baseline - base, -10, 10) * np.array(
        [0.025, 0.20, 0.20], dtype=np.float32
    )
    blended = base + weight * (shift + adjustment)
    out = rgb.copy()
    # Apply just the smooth-layer colour difference to the unmodified RGB samples.
    change = cv2.cvtColor(blended, cv2.COLOR_LAB2RGB) - cv2.cvtColor(
        base, cv2.COLOR_LAB2RGB
    )
    corrected = rgb[region].astype(np.float32) / 255 + change
    active = weight[:, :, 0] > 0
    out[region][active] = np.rint(np.clip(corrected[active], 0, 1) * 255).astype(
        np.uint8
    )
    return out


def render(engine, rgb, profile, target, coverage):
    estimate, points, skin = engine.measure(rgb, profile)
    alpha = coverage_mask(points, skin)
    frame = apply_colour(
        rgb, alpha, np.asarray(estimate["lab"], dtype=np.float32), target, coverage
    )
    output = BytesIO()
    Image.fromarray(frame).save(output, format="PNG")
    return output.getvalue()
