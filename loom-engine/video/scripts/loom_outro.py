"""Rebuild the approved chat outro from the prospect UI and the second camera take."""
import numpy as np
from render_fonts import bold_caption_font
import cv2 as cv
import sys
from pathlib import Path
from PIL import Image, ImageDraw
from functools import lru_cache
cv.setNumThreads(2)
work = Path(sys.argv[2])
imgs = [cv.imread(sys.argv[1] + '/' + f + '.png') for f in ['ai_assistant', 'setup', 'formal_quote_vat']]
if any((image is None or image.shape[:2] != (1800, 2880) for image in imgs)):
    raise ValueError('Expected 2x app screenshots')
faces = np.memmap(work / 'face.raw', dtype='uint8', mode='r').reshape(-1, 300, 300, 3)
old = np.memmap(work / 'old.raw', dtype='uint8', mode='r').reshape(-1, 1080, 1920, 3)
field_y = float(sys.argv[3])
mint = (183, 242, 99)
gold = (88, 194, 255)

def ease(t, a, b):
    u = max(0, min(1, (t - a) / (b - a)))
    return u * u * (3 - 2 * u)

def path(t, keys):
    p = np.array(keys[0][1:], float)
    for (a, b) in zip(keys, keys[1:]):
        if t < b[0]:
            return p + (np.array(b[1:]) - p) * ease(t, a[0], b[0])
        p = np.array(b[1:], float)
    return p

@lru_cache(None)
def label(txt, size, bg, fg):
    font = bold_caption_font(size)
    (l, u, r, b) = font.getbbox(txt)
    (w, h) = (r - l + 48, size + 32)
    img = Image.new('RGBA', (w, h))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((0, 0, w - 1, h - 1), radius=15, fill=bg)
    d.text((24 - l, (h - b + u) // 2 - u), txt, font=font, fill=fg)
    a = np.asarray(img)
    return (a[:, :, 2::-1].copy(), a[:, :, 3:] / 255.0)

def put(im, x, y, item, opacity=1):
    (rgb, mask) = item
    (h, w) = rgb.shape[:2]
    x = int(x - w / 2)
    y = int(y - h / 2)
    reg = im[y:y + h, x:x + w]
    alpha = mask * opacity
    reg[:] = reg * (1 - alpha) + rgb * alpha

def ring(im, x, y, w, h, c, r=18):
    (x, y, w, h) = map(round, (x, y, w, h))
    for (i, j, a) in [(x + r, y + r, 180), (x + w - r, y + r, 270), (x + r, y + h - r, 90), (x + w - r, y + h - r, 0)]:
        cv.ellipse(im, (i, j), (r, r), 0, a, a + 90, c, 4, cv.LINE_AA)
    for j in [y, y + h]:
        cv.line(im, (x + r, j), (x + w - r, j), c, 4, cv.LINE_AA)
    for i in [x, x + w]:
        cv.line(im, (i, y + r), (i, y + h - r), c, 4, cv.LINE_AA)

def screen(t, j):
    if j == 0:
        keys = [(0, 408, 205, 601),
            (1.55, 425, 216, 528),
            (3.62, 425, 233, 483),
            (4.81, 477, 306, 383)]
    elif j == 1:
        keys = [(4.81, 420, 139, 488),
            (6.4, 388, 128, 400),
            (7.6, 388, 132, 397),
            (9.23, 425, 233, 444),
            (11.95, 435, 248, 432),
            (13.4, 442, 248, 417)]
    elif j == 2:
        keys = [(13, 360, 226, 536),
            (14.6, 351, 343, 470),
            (16.95, 350, 351, 449)]
    else:
        keys = [(16.9, 427, 279, 492),
            (18.5, 426, 324, 438),
            (19.55, 426, 325, 428),
            (21, 427, 328, 418),
            (22.35, 426, 333, 410),
            (24.36, 426, 333, 403),
            (26.33, 425, 218, 583),
            (29.7, 425, 216, 560)]
    (x, y, w) = path(t, keys)
    if j == 3:
        y += (field_y - 313) * (1 - ease(t, 24.36, 26.33))
    k = 1920 / w
    im = cv.warpAffine(imgs[[0, 1, 2, 1][j]], np.array([[k / 4, 0, 960 - x * k], [0, k / 4, 540 - y * k]]), (1920, 1080), borderMode=cv.BORDER_REPLICATE)

    def pos(a, b):
        return (round(960 + (a - x) * k), round(540 + (b - y) * k))

    def focus(a, b, w, h, start, end, c=mint):
        m = ease(t, start, start + 0.23) * (1 - ease(t, end - 0.25, end))
        if m <= 0:
            return
        (X, Y) = pos(a, b)
        (W, H) = (w * k, h * k)
        layer = cv.convertScaleAbs(im, alpha=0.51)
        layer[max(0, Y):Y + round(H), max(0, X):X + round(W)] = im[max(0, Y):Y + round(H), max(0, X):X + round(W)]
        ring(layer, X, Y, W, H, c)
        cv.addWeighted(layer, m, im, 1 - m, 0, im)

    def pointer(a, b, start, hit):
        if t < start:
            return
        m = ease(t, start, hit)
        (X, Y) = pos(a + 28 * (1 - m), b + 22 * (1 - m))
        pts = np.array([[0, 0], [3, 48], [15, 36], [25, 56], [35, 51], [25, 31], [43, 30]]) + [X, Y]
        if hit < t < hit + 0.4:
            cv.circle(im, (X, Y), int(70 * (t - hit) / 0.4), mint, 3, cv.LINE_AA)
        cv.fillPoly(im, [pts.astype('int32')], (255, 255, 255), cv.LINE_AA)
        cv.polylines(im, [pts.astype('int32')], True, (22, 26, 23), 3, cv.LINE_AA)

    def tag(txt, x, y, a, b, size=57):
        op = ease(t, a, a + 0.22) * (1 - ease(t, b - 0.2, b))
        if op:
            put(im, x, y + 14 * (1 - op), label(txt, size, '#78f1c4', '#07251d'), op)
    if j == 0:
        tag('No sales call', 960, 492, 1.56, 3.77, 74)
        focus(511, 330, 99, 31, 3.76, 4.99)
        pointer(586, 346, 3.86, 4.68)
    elif j == 1:
        focus(303, 98, 73, 31, 5.04, 7.62)
        focus(231, 195, 386, max(46, field_y - 267), 8.54, 11.29)
    elif j == 2:
        focus(175, 335, 370, 47, 14.32, 16.81, gold)
    else:
        focus(239, field_y, 374, 54, 17.63, 24.85)
        tag('@human', 960, 426, 19.08, 21.18, 80)
        tag('AI messages our team', 960, 426, 21.18, 24.82, 58)
        tag('Try it below ↓', 960, 798, 26.24, 31)
    return im
subs = [(0.65, 'And by the way,'),
    (1.73, 'we’re not going to put you on a sales call'),
    (3.67, 'or waste your time.'),
    (4.89, 'We’ve built a personal AI assistant'),
    (7.08, 'for your business'),
    (8.16, 'that will help you identify'),
    (9.65, 'any gaps in your current setup'),
    (11.23, 'and how we can fix them.'),
    (13.11, 'It’ll also tell you what our quoting system'),
    (15.35, 'won’t do on its own.'),
    (17.09, 'And if you ever need our help,'),
    (19.02, 'simply tag @human in the chat'),
    (21.03, 'to connect directly with our team'),
    (22.84, 'and clear up any questions.'),
    (25, 'Anyways, I’ll leave you to have a look around'),
    (27.12, 'and see how this could work for your business.'),
    (29.45, '')]
mask = np.zeros((300, 300), np.uint8)
cv.circle(mask, (150, 150), 150, 255, -1, cv.LINE_AA)

def frame(i):
    t = i / 30
    im = screen(t, 0 if t < 4.82 else 1 if t < 13.2 else 2 if t < 16.93 else 3)
    for (at, j) in [(4.82, 1), (13.2, 2), (16.93, 3)]:
        if abs(t - at) < 0.13:
            u = ease(t, at - 0.13, at + 0.13)
            im = cv.addWeighted(screen(t, j - 1), 1 - u, screen(t, j), u, 0)
    cv.circle(im, (198, 871), 155, (235, 245, 248), -1, cv.LINE_AA)
    cv.copyTo(faces[i], mask, im[721:1021, 48:348])
    txt = next((txt for (a, txt) in reversed(subs) if t >= a), '')
    if txt:
        put(im, 960, 972, label(txt, 47, '#070c0bf2', 'white'))
    if i < 15:
        a = ease(t, 0.035, 0.48)
        im = cv.addWeighted(old[i], 1 - a, im, a, 0)
    return im
for index in range(891):
    sys.stdout.buffer.write(frame(index).tobytes())
