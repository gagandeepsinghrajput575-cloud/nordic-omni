#!/usr/bin/env python3
"""
Playwright 2x Retina Screenshot Capturer for the live Nordic-Omni App.
Captures real UI screens from http://localhost:3000 into public/app-ui/*.png
so Remotion composites authentic app screens with zero synthetic mockups.
"""

import argparse
import os
from playwright.sync_api import sync_playwright  # type: ignore

CAPTURES = [
    ("inbox.png", "/inbox", "Qualified enquiries inbox"),
    ("receptionist_toggle.png", "/settings/receptionist", "AI receptionist toggle & settings"),
    ("draft_quote_vat.png", "/quotes", "Draft quote with 25% Danish VAT"),
    ("gbp_upload.png", "/gbp", "Google Business Profile photo & review flow"),
    ("ai_assistant.png", "/assistant", "Private AI business assistant"),
]


def main() -> None:
    parser = argparse.ArgumentParser(description="Capture 2x Retina screenshots of live Nordic-Omni app.")
    parser.add_argument("--base-url", default="http://localhost:3000", help="Running Next.js app URL")
    parser.add_argument("--out-dir", required=True, help="Destination directory (e.g. public/app-ui)")
    args = parser.parse_args()

    os.makedirs(args.out_dir, exist_ok=True)

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(
            viewport={"width": 1280, "height": 800},
            device_scale_factor=2,
            color_scheme="dark",
        )
        page = context.new_page()

        for filename, route, label in CAPTURES:
            url = f"{args.base_url.rstrip('/')}{route}"
            dest = os.path.join(args.out_dir, filename)
            try:
                page.goto(url, wait_until="networkidle", timeout=15000)
                page.wait_for_timeout(800)
                page.screenshot(path=dest, full_page=False)
                print(f"[OK] {label:42s} -> {dest}")
            except Exception as exc:
                print(f"[WARN] Could not capture {url}: {exc}")

        browser.close()


if __name__ == "__main__":
    main()
