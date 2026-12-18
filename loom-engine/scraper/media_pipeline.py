"""Deterministic, zero-GenAI, zero-neural-net image & color processing pipeline.

Uses Pillow (EXIF auto-orientation + Lanczos resize) and OpenCV headless
(Haar Cascade frontal + flipped-profile face detection, Sobel energy fallback,
resolution-invariant Laplacian sharpness scoring, and seeded k-means swatches).
"""

from __future__ import annotations

import colorsys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageOps

from schemas import CropBox, PhotoAsset

SHARPNESS_FLOOR = 100.0


def compute_laplacian_sharpness(image_path: Path) -> float:
    """Resolution-invariant Laplacian variance (resized to 800px long edge)."""
    with Image.open(image_path) as raw:
        img = ImageOps.exif_transpose(raw).convert("L")
        w, h = img.size
        long_edge = max(w, h)
        if long_edge > 800:
            scale = 800.0 / long_edge
            img = img.resize(
                (max(1, int(round(w * scale))), max(1, int(round(h * scale)))),
                Image.Resampling.LANCZOS,
            )
        arr = np.array(img, dtype=np.uint8)
    return float(cv2.Laplacian(arr, cv2.CV_64F).var())


def _load_haar_cascade(filename: str) -> cv2.CascadeClassifier | None:
    cascade_dir = getattr(cv2.data, "haarcascades", "")
    if not cascade_dir:
        return None
    path = Path(cascade_dir) / filename
    if not path.exists():
        return None
    clf = cv2.CascadeClassifier(str(path))
    return None if clf.empty() else clf


def _detect_faces_classical(gray: np.ndarray) -> list[tuple[int, int, int, int]]:
    """Detect frontal and left/right profile faces using classical Haar Cascades."""
    boxes: list[tuple[int, int, int, int]] = []
    frontal = _load_haar_cascade("haarcascade_frontalface_default.xml")
    profile = _load_haar_cascade("haarcascade_profileface.xml")

    if frontal is not None:
        detected = frontal.detectMultiScale(
            gray, scaleFactor=1.1, minNeighbors=5, minSize=(40, 40)
        )
        for x, y, w, h in detected:
            boxes.append((int(x), int(y), int(w), int(h)))

    if not boxes and profile is not None:
        h_img, w_img = gray.shape[:2]
        for flipped in (False, True):
            target = cv2.flip(gray, 1) if flipped else gray
            detected = profile.detectMultiScale(
                target, scaleFactor=1.1, minNeighbors=5, minSize=(40, 40)
            )
            for x, y, w, h in detected:
                real_x = (w_img - int(x) - int(w)) if flipped else int(x)
                boxes.append((real_x, int(y), int(w), int(h)))

    return boxes


def _compute_crop_window(
    src_w: int,
    src_h: int,
    target_w: int,
    target_h: int,
    gray: np.ndarray,
    faces: list[tuple[int, int, int, int]],
) -> tuple[tuple[int, int, int, int], CropBox]:
    """Compute a target-aspect crop protecting detected faces or Sobel detail."""
    target_ratio = target_w / target_h
    src_ratio = src_w / src_h

    if src_ratio > target_ratio:
        crop_h = src_h
        crop_w = int(round(src_h * target_ratio))
    else:
        crop_w = src_w
        crop_h = int(round(src_w / target_ratio))

    crop_w = max(1, min(crop_w, src_w))
    crop_h = max(1, min(crop_h, src_h))

    if faces:
        # Union of faces with extra headroom on top so heads are never sliced
        min_x = min(x for x, _, _, _ in faces)
        min_y = min(y for _, y, _, _ in faces)
        max_x = max(x + w for x, _, w, _ in faces)
        max_y = max(y + h for _, y, _, h in faces)
        cx = (min_x + max_x) / 2.0
        # Bias vertical center upward slightly to protect hair/headroom
        cy = min_y + (max_y - min_y) * 0.38
    else:
        # Sobel gradient-energy centroid for non-face construction shots
        gx = cv2.Sobel(gray, cv2.CV_64F, 1, 0, ksize=3)
        gy = cv2.Sobel(gray, cv2.CV_64F, 0, 1, ksize=3)
        mag = np.hypot(gx, gy)
        total = float(mag.sum())
        if total > 1e-6:
            ys, xs = np.indices(mag.shape)
            cx = float((mag * xs).sum() / total)
            cy = float((mag * ys).sum() / total)
        else:
            cx = src_w / 2.0
            # Portrait fallback: north bias (upper third)
            cy = src_h * 0.35 if src_h > src_w else src_h / 2.0

    left = int(round(cx - crop_w / 2.0))
    top = int(round(cy - crop_h / 2.0))
    left = max(0, min(left, src_w - crop_w))
    top = max(0, min(top, src_h - crop_h))

    norm = CropBox(
        x=round(left / src_w, 4),
        y=round(top / src_h, 4),
        width=round(crop_w / src_w, 4),
        height=round(crop_h / src_h, 4),
    )
    return (left, top, left + crop_w, top + crop_h), norm


def extract_muted_swatch(img_rgb: Image.Image) -> str:
    """Extract a deterministic WCAG-friendly muted swatch via seeded cv2.kmeans."""
    small = img_rgb.resize((64, 64), Image.Resampling.BILINEAR)
    pixels = np.array(small, dtype=np.float32).reshape(-1, 3)

    cv2.setRNGSeed(1337)
    criteria = (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 20, 1.0)
    _, labels, centers = cv2.kmeans(
        pixels, 5, None, criteria, 3, cv2.KMEANS_PP_CENTERS
    )
    counts = np.bincount(labels.flatten())
    order = np.argsort(-counts)

    chosen = centers[order[0]]
    for idx in order:
        r, g, b = centers[idx] / 255.0
        _, s, v = colorsys.rgb_to_hsv(r, g, b)
        if 0.12 <= s <= 0.75 and 0.18 <= v <= 0.85:
            chosen = centers[idx]
            break

    r, g, b = (float(chosen[0]) / 255.0, float(chosen[1]) / 255.0, float(chosen[2]) / 255.0)
    h, l, s = colorsys.rgb_to_hls(r, g, b)
    # Clamp lightness & saturation to a calm muted editorial border tone
    muted_s = min(s, 0.28)
    muted_l = max(0.22, min(l, 0.42))
    mr, mg, mb = colorsys.hls_to_rgb(h, muted_l, muted_s)
    return "#{:02X}{:02X}{:02X}".format(
        int(round(mr * 255)), int(round(mg * 255)), int(round(mb * 255))
    )


def normalize_photo(
    input_path: Path,
    output_path: Path,
    rel_posix_path: str,
    target_width: int = 820,
    target_height: int = 920,
    min_sharpness: float = SHARPNESS_FLOOR,
) -> PhotoAsset | None:
    """EXIF-orient, blur-check, face-safe crop, and save WebP photo."""
    sharpness = compute_laplacian_sharpness(input_path)
    if sharpness < min_sharpness:
        return None

    with Image.open(input_path) as raw:
        # Bound Sobel and face-detection buffers even for large phone photos.
        raw.draft("RGB", (2048, 2048))
        oriented = ImageOps.exif_transpose(raw).convert("RGB")
        oriented.thumbnail((2048, 2048), Image.Resampling.LANCZOS)
        src_w, src_h = oriented.size
        if src_w < 300 or src_h < 300:
            return None

        gray = cv2.cvtColor(np.array(oriented, dtype=np.uint8), cv2.COLOR_RGB2GRAY)
        faces = _detect_faces_classical(gray)
        (left, top, right, bottom), norm_crop = _compute_crop_window(
            src_w, src_h, target_width, target_height, gray, faces
        )

        cropped = oriented.crop((left, top, right, bottom)).resize(
            (target_width, target_height), Image.Resampling.LANCZOS
        )
        output_path.parent.mkdir(parents=True, exist_ok=True)
        cropped.save(output_path, format="WEBP", quality=92)
        swatch = extract_muted_swatch(cropped)

    return PhotoAsset(
        file=rel_posix_path,
        width=target_width,
        height=target_height,
        sharpness=round(sharpness, 1),
        has_face=len(faces) > 0,
        crop_box=norm_crop,
        muted_swatch=swatch,
    )
