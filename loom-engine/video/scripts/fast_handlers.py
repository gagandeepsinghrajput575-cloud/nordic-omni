"""Fast-compositor handlers: lens (screenshot camera) and print card.

Implements the contracts in FAST-RENDER-INTEGRATION-SPEC.md sections 8.5 and 8.6.
Pure numpy / OpenCV / Pillow - no Remotion, no browser.

A handler takes the current BGR uint8 frame, the frame index ``i`` inside the
manifest point (0 = point start, 30 fps) and a ``ctx`` dict, and returns the frame.

lens ctx:      image, box=(x,y,w,h), focus_from=(cx,cy,sw,sh), focus_to, move,
               duration, highlight=(x,y,w,h), at, pointer=(x,y), accent
print ctx:     image, x, y, w, h, angle, u, gray, label (label text goes to the
               overlay pass, not here)
Values may be constants or callables of ``d`` (seconds since point start).
"""
from __future__ import annotations

import numpy as np
import cv2 as cv
from PIL import Image, ImageDraw

W, H = 1920, 1080

TEAR = [
    (0, 1), (9, 1.4), (14, 0), (29, 1), (41, .4), (52, 1.2), (69, 0), (81, 1),
    (98, .5), (100, 12), (99, 37), (100, 70), (99, 98.8), (88, 100), (73, 99),
    (49, 100), (39, 99), (26, 99.8), (11, 99), (1, 100), (0, 81), (1, 62),
    (0, 52), (1, 37),
]

PAPER = (0xf5, 0xf2, 0xea)


def clip(v):
    return min(1.0, max(0.0, v))


def smooth(t, d=0.0, l=0.52):
    u = clip((t - d) / l) if l else 1.0
    return u * u * (3 - 2 * u)


def ease(t, d=0.0, l=0.52):
    return 1 - (1 - clip((t - d) / l)) ** 4


def _val(v, d):
    if callable(v):
        return v(d)
    if isinstance(v, (list, tuple, np.ndarray)):
        return float(v[min(len(v) - 1, max(0, int(round(d * 30))))])
    return 0.0 if v is None else float(v)


def load_image(path):
    """Read an image like a browser would: honour an embedded ICC profile."""
    from io import BytesIO
    from PIL import ImageCms

    with Image.open(path) as im:
        icc = im.info.get("icc_profile")
        if icc:
            im = ImageCms.profileToProfile(im.convert("RGB"), ImageCms.ImageCmsProfile(BytesIO(icc)),
                                          ImageCms.createProfile("sRGB"))
        else:
            im = im.convert("RGB")
        rgb = np.array(im)
    return cv.cvtColor(rgb, cv.COLOR_RGB2BGR)


def _paste(canvas, patch, x, y):
    """Paste ``patch`` at (x, y) into canvas, clipping at the borders."""
    ch, cw = canvas.shape[:2]
    ph, pw = patch.shape[:2]
    x0, y0 = max(0, x), max(0, y)
    x1, y1 = min(cw, x + pw), min(ch, y + ph)
    if x1 <= x0 or y1 <= y0:
        return
    canvas[y0:y1, x0:x1] = patch[y0 - y:y1 - y, x0 - x:x1 - x]


def _rounded_mask(x, y, w, h, radius):
    mask = np.zeros((H, W), np.uint8)
    if radius > 0:
        cv.rectangle(mask, (x, y + radius), (x + w, y + h - radius), 255, -1)
        cv.rectangle(mask, (x + radius, y), (x + w - radius, y + h), 255, -1)
        for cx, cy in ((x + radius, y + radius), (x + w - radius, y + radius),
                       (x + radius, y + h - radius), (x + w - radius, y + h - radius)):
            cv.circle(mask, (cx, cy), radius, 255, -1)
    else:
        cv.rectangle(mask, (x, y), (x + w, y + h), 255, -1)
    return mask


def _pointer(canvas, px, py, accent, click, pulse):
    if click <= 0:
        return
    op = clip(click * 5)
    ring_op = op * (1 - pulse)
    if ring_op > 0:
        radius = int(round(17 * (1 + pulse * 4)))
        color = tuple(int(c * ring_op + bg * (1 - ring_op)) for c, bg in zip(accent, (17, 16, 15)))
        cv.circle(canvas, (int(round(px)), int(round(py))), radius, color, 2, cv.LINE_AA)
    path = np.float32([(3, 4), (6, 57), (20, 44), (31, 66), (43, 60), (32, 39), (52, 38)])
    scale = (1 - 0.2 * np.sin(np.pi * pulse)) * 1.0
    pts = (path * scale + (px, py)).astype(np.int32)
    if op < 1:
        pts = pts
    cv.fillPoly(canvas, [pts], (255, 255, 255), cv.LINE_AA)
    cv.polylines(canvas, [pts], True, (23, 25, 26), 4, cv.LINE_AA)


def lens(frame, i, ctx):
    """A camera over an app screenshot: interpolating focus, zoom, ring, pointer."""
    box = ctx.get("box") or [0, 0, W, H]
    bx, by, bw, bh = box
    img = ctx["image"]
    ih, iw = img.shape[:2]
    d = i / 30.0
    m = smooth(d, _val(ctx.get("move", 0.36), d), _val(ctx.get("duration", 2.0), d))
    f = ctx["focus_from"]
    t = ctx.get("focus_to") or f
    cx = f[0] + m * (t[0] - f[0])
    cy = f[1] + m * (t[1] - f[1])
    sw = f[2] + m * (t[2] - f[2])
    sh = f[3] + m * (t[3] - f[3])
    k = max(bw / sw, bh / sh) * (1 + 0.006 * d)
    X = bx + bw / 2 - cx * k
    Y = by + bh / 2 - cy * k

    shot_w = max(1, int(round(800 * k)))
    shot_h = max(1, int(round(shot_w * ih / iw)))
    shot = cv.resize(img, (shot_w, shot_h), interpolation=cv.INTER_AREA)

    radius = 30 if bw < W else 0
    mask = _rounded_mask(int(bx), int(by), int(bw), int(bh), radius)
    layer = np.zeros_like(frame)
    _paste(layer, shot, int(round(X)), int(round(Y)))
    frame[mask == 255] = layer[mask == 255]

    at = _val(ctx.get("at", 0), d)
    accent = ctx.get("accent") or (0x39, 0xaf, 0xf5)

    hl = ctx.get("highlight")
    if hl:
        u = ease(d, at, 0.56)
        if u > 0:
            hx, hy = int(round(X + hl[0] * k)), int(round(Y + hl[1] * k))
            hw, hh = int(round(hl[2] * k)), int(round(hl[3] * k))
            scrim = frame.copy()
            scrim[mask == 255] = (frame[mask == 255] * 0.6).astype(np.uint8)
            hole = np.zeros((H, W), np.uint8)
            r = min(21, hw // 2, hh // 2)
            cv.rectangle(hole, (hx + r, hy), (hx + hw - r, hy + hh), 255, -1)
            cv.rectangle(hole, (hx, hy + r), (hx + hw, hy + hh - r), 255, -1)
            for ccx, ccy in ((hx + r, hy + r), (hx + hw - r, hy + r), (hx + r, hy + hh - r), (hx + hw - r, hy + hh - r)):
                cv.circle(hole, (ccx, ccy), r, 255, -1)
            scrim[hole == 255] = frame[hole == 255]
            frame[:] = cv.addWeighted(scrim, u, frame, 1 - u, 0)
            ring = frame.copy()
            cv.rectangle(ring, (hx + r, hy), (hx + hw - r, hy + hh), accent, 4, cv.LINE_AA)
            cv.rectangle(ring, (hx, hy + r), (hx + hw, hy + hh - r), accent, 4, cv.LINE_AA)
            for ccx, ccy in ((hx + r, hy + r), (hx + hw - r, hy + r), (hx + r, hy + hh - r), (hx + hw - r, hy + hh - r)):
                cv.ellipse(ring, (ccx, ccy), (r, r), 0, 180 if ccy == hy + r else 0,
                           360 if ccy == hy + r else 180, accent, 4, cv.LINE_AA)
            cv.addWeighted(ring, u, frame, 1 - u, 0, frame)

    pointer = ctx.get("pointer")
    if pointer:
        click = smooth(d, at - 0.95, 0.99)
        pulse = clip((d - at) / 0.49)
        _pointer(frame, X + pointer[0] * k, Y + pointer[1] * k, accent, click, pulse)
    return frame


def _cover(img, w, h):
    ih, iw = img.shape[:2]
    s = max(w / iw, h / ih)
    nw, nh = max(w, int(round(iw * s))), max(h, int(round(ih * s)))
    resized = cv.resize(img, (nw, nh), interpolation=cv.INTER_AREA)
    x0, y0 = (nw - w) // 2, (nh - h) // 2
    return resized[y0:y0 + h, x0:x0 + w]


def _gray(img):
    g = img[..., 0] * 0.0722 + img[..., 1] * 0.7152 + img[..., 2] * 0.2126
    out = np.clip((g / 255 - 0.5) * 1.13 + 0.5, 0, 1) * 255
    return np.repeat(out.astype(np.uint8)[..., None], 3, axis=2)


def print_card(frame, i, ctx):
    """A torn-paper photo card with a pop-in (opacity, lift, rotate, scale)."""
    d = i / 30.0
    x, y, w, h = (int(ctx[k]) for k in ("x", "y", "w", "h"))
    u = clip(_val(ctx.get("u", 1), d))
    angle = _val(ctx.get("angle", 0), d)
    gray = _val(ctx.get("gray", 1), d) >= 0.5
    img = ctx["image"]
    if gray:
        img = _gray(img)

    S = 2
    cw, ch = int(w * S), int(h * S)
    paper = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    draw = ImageDraw.Draw(paper)
    draw.polygon([(px / 100 * cw, py / 100 * ch) for px, py in TEAR], fill=PAPER + (255,))

    pad = 22 * S
    photo = _cover(img, cw - 2 * pad, ch - 2 * pad)
    photo_layer = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    photo_layer.paste(Image.fromarray(cv.cvtColor(photo, cv.COLOR_BGR2RGB)).convert("RGBA"), (pad, pad))
    overlay = np.zeros((ch, cw, 4), np.uint8)
    yy, xx = np.mgrid[0:ch, 0:cw]
    dots = ((xx % (4 * S)) < S) & ((yy % (4 * S)) < S) & (xx >= pad) & (xx < cw - pad) & (yy >= pad) & (yy < ch - pad)
    overlay[dots] = (0, 0, 0, 170)
    photo_layer = Image.alpha_composite(photo_layer, Image.fromarray(overlay, "RGBA"))
    card = Image.alpha_composite(paper, photo_layer)

    scale = 0.93 + 0.07 * u
    M = cv.getRotationMatrix2D((cw / 2, ch / 2), -angle, scale / S)
    M[0, 2] += x + w / 2 - cw / 2
    M[1, 2] += y + h / 2 - ch / 2 + (1 - u) * 85
    card_np = cv.cvtColor(np.array(card), cv.COLOR_RGBA2BGRA)
    warped = cv.warpAffine(card_np, M, (W, H), flags=cv.INTER_LINEAR, borderMode=cv.BORDER_CONSTANT)
    bgr, alpha = warped[..., :3], warped[..., 3].astype(np.float32) / 255

    shadow = np.roll(np.roll(alpha, 17, axis=0), 2, axis=1)
    shadow = cv.GaussianBlur(shadow, (0, 0), 8.5) * (0x55 / 255) * clip(u * 2.3)
    frame[:] = (frame * (1 - shadow[..., None]) + shadow[..., None] * 0).astype(np.uint8)

    op = clip(u * 2.3)
    a = (alpha * op)[..., None]
    frame[:] = (frame * (1 - a) + bgr * a).astype(np.uint8)
    return frame
