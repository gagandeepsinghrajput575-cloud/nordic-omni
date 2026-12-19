"""Resolve the system font used in burned-in captions on Mac and Windows."""
import os
from pathlib import Path

from PIL import ImageFont


def bold_caption_font(size: int):
    windows_dir = Path(os.environ.get("WINDIR", r"C:\Windows"))
    known = (
        os.getenv("LOOM_CAPTION_FONT"),
        "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
        str(windows_dir / "Fonts" / "arialbd.ttf"),
        "Arial Bold.ttf",
        "DejaVuSans-Bold.ttf",
    )
    for candidate in known:
        if candidate:
            try:
                return ImageFont.truetype(candidate, size)
            except OSError:
                continue
    raise RuntimeError("Install Arial Bold or set LOOM_CAPTION_FONT to a bold .ttf file.")
