"""Lightweight, $0, macOS and Windows Playwright prospect scraper.

Captures:
1. Website 2x Retina hero + contact screenshots (hiding Danish cookie banners & chat widgets),
   declared brand palette/fonts/logo, services, hours, CVR, and EXIF-safe normalized photos.
2. Google Business Profile 2x Retina screenshots in BOTH Danish (hl=da&gl=dk) and English
   (hl=en&gl=dk) with exact 2x physical + 0..1 normalized hours_bbox, reviews_bbox, and
   unanswered_bbox for Remotion v4 SVG circling.

Outputs:
  <out_dir>/<slug>/prospect_bundle.json
  <out_dir>/<slug>/site_hero.png
  <out_dir>/<slug>/site_contact.png
  <out_dir>/<slug>/gbp_card_da.png (+ gbp_card_en.png)
  <out_dir>/<slug>/gbp_unanswered_da.png (+ gbp_unanswered_en.png)
  <out_dir>/<slug>/photos/photo_01.webp ...
"""

from __future__ import annotations

import argparse
import csv
import gc
import ipaddress
import json
import re
import socket
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal
from urllib.parse import parse_qsl, urlencode, urljoin, urlparse, urlunparse

from urllib.request import Request, build_opener, HTTPRedirectHandler
import idna
from bs4 import BeautifulSoup
from PIL import Image
import hashlib
import tempfile
import os

from media_pipeline import compute_laplacian_sharpness, normalize_photo
from schemas import (
    Assets,
    BBox,
    Brand,
    Company,
    GBPData,
    GBPLocaleCapture,
    LoomConfig,
    Meta,
    NormalizedRect,
    ProspectBundle,
    UnansweredReview,
)

# Force UTF-8 stdout on Windows 11 PowerShell so Danish characters never crash logging
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

VIEWPORT = {"width": 1440, "height": 900}
DPR = 2

SOCIAL_OR_DIRECTORY_HOSTS = (
    "facebook.com",
    "fb.com",
    "instagram.com",
    "linkedin.com",
    "haandvaerker.dk",
    "håndværker.dk",
    "byggetilbud.dk",
    "3byggetilbud.dk",
    "trustpilot.com",
    "krak.dk",
    "degulesider.dk",
    "proff.dk",
)

HIDE_BANNERS_CSS = """
#CybotCookiebotDialog,
#CybotCookiebotDialogBodyUnderlay,
#CybotCookiebotDialogPoweredbyCybot,
#cookie-information-template-wrapper,
.coi-banner__wrapper,
#coiOverlay,
.cky-consent-container,
.cky-overlay,
.cky-revisit-bottom-left,
#onetrust-consent-sdk,
.onetrust-pc-dark-filter,
#cmplz-cookiebanner-container,
.cmplz-cookiebanner,
.cmplz-manage-consent,
#cookie-notice,
#BorlabsCookieBox,
#usercentrics-root,
.cc-window,
.cc-banner,
[id*="cookie-banner" i],
[class*="cookie-banner" i],
[id*="cookieconsent" i],
[class*="cookieconsent" i],
#hubspot-messages-iframe-container,
.intercom-lightweight-app,
#intercom-container,
.crisp-client,
#launcher,
#tidio-chat,
.fb_dialog,
iframe[src*="tawk.to" i],
iframe[title*="chat" i],
iframe[title*="messenger" i] {
  display: none !important;
  visibility: hidden !important;
  opacity: 0 !important;
  pointer-events: none !important;
}
html, body {
  overflow: auto !important;
  position: static !important;
}
"""

PURGE_SHADOW_MODALS_JS = """
(() => {
  document.querySelectorAll('#usercentrics-root, #didomi-host, [id*="consent" i]').forEach(el => el.remove());
  const vw = window.innerWidth, vh = window.innerHeight;
  for (const el of document.querySelectorAll('div, section, aside')) {
    const s = getComputedStyle(el);
    if (s.position !== 'fixed' && s.position !== 'sticky') continue;
    const r = el.getBoundingClientRect();
    const areaRatio = (r.width * r.height) / Math.max(1, vw * vh);
    const txt = (el.innerText || '').toLowerCase();
    if (areaRatio > 0.15 && /(cookie|samtykke|privatliv|accepter|afvis|accept all)/i.test(txt)) {
      el.remove();
    }
  }
})();
"""

EXTRACT_SITE_BRAND_JS = """
(() => {
  const themeMeta = document.querySelector('meta[name="theme-color"]')?.getAttribute('content') || null;
  const rootStyle = getComputedStyle(document.documentElement);
  const declaredVars = {};
  for (const name of ['--primary', '--brand', '--accent', '--background', '--foreground']) {
    const val = rootStyle.getPropertyValue(name).trim();
    if (val) declaredVars[name] = val;
  }
  const headingFont = getComputedStyle(document.querySelector('h1') || document.body).fontFamily || 'Inter';
  const bodyFont = getComputedStyle(document.body).fontFamily || 'Inter';
  const headerSvg = document.querySelector('header svg, nav svg');
  const headerImg = document.querySelector('header img[src], nav img[src]');
  const logoSvg = headerSvg ? headerSvg.outerHTML : null;
  const logoImgSrc = headerImg ? headerImg.src : null;

  const colorCounts = new Map();
  document.querySelectorAll("a, button, [role='button'], header").forEach((el) => {
    const bg = getComputedStyle(el).backgroundColor;
    const m = bg.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)/);
    if (!m) return;
    const [r, g, b] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    const sat = mx === 0 ? 0 : (mx - mn) / mx;
    if (sat > 0.25 && mx > 35 && mn < 235) {
      const hex = '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase();
      colorCounts.set(hex, (colorCounts.get(hex) || 0) + 1);
    }
  });
  const rankedAccents = [...colorCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([h]) => h);

  const contactCandidates = [...document.querySelectorAll('a[href]')]
    .map(a => ({ href: a.href, text: (a.innerText || '').trim() }))
    .filter(l => l.href.startsWith(location.origin) && /(\\bkontakt\\b|\\bcontact\\b|\\btilbud\\b|\\bring\\b|\\bbook\\b)/i.test(l.href + ' ' + l.text));
  // Prefer a real page over a same-page anchor ("Spring til indhold" used to win).
  const contactLink = contactCandidates.find(l => new URL(l.href).pathname !== '/') || contactCandidates[0];

  const photos = [...document.querySelectorAll('img[src]')]
    .filter(img => img.naturalWidth >= 450 && img.naturalHeight >= 300)
    .filter(img => !/(logo|icon|sprite|cookie|flag)/i.test(img.src + ' ' + (img.alt || '')))
    .slice(0, 6)
    .map(img => img.currentSrc || img.src);

  return {
    themeMeta,
    declaredVars,
    rankedAccents,
    headingFont,
    bodyFont,
    logoSvg,
    logoImgSrc,
    contactUrl: contactLink ? contactLink.href : null,
    photos,
  };
})();
"""

EXTRACT_GBP_BBOX_JS = """
(() => {
  const dpr = window.devicePixelRatio || 2;
  const main = document.querySelector('div[role="main"]') || document.body;

  const toBox = (rect, matchedText, padX = 12, padY = 8) => {
    if (!rect || rect.width <= 4 || rect.height <= 4) return null;
    const x = Math.max(0, rect.left - padX);
    const y = Math.max(0, rect.top - padY);
    const w = Math.min(window.innerWidth - x, rect.width + padX * 2);
    const h = Math.min(window.innerHeight - y, rect.height + padY * 2);
    return {
      x: Math.round(x * dpr),
      y: Math.round(y * dpr),
      width: Math.max(1, Math.round(w * dpr)),
      height: Math.max(1, Math.round(h * dpr)),
      viewport_width: window.innerWidth,
      viewport_height: window.innerHeight,
      dpr,
      norm: {
        x: +(x / window.innerWidth).toFixed(4),
        y: +(y / window.innerHeight).toFixed(4),
        width: +Math.min(1, w / window.innerWidth).toFixed(4),
        height: +Math.min(1, h / window.innerHeight).toFixed(4),
      },
      matched_text: matchedText || null,
    };
  };

  const hoursRegex = /(Lukker|Åbner|Åben|Lukket|Closes|Opens|Open|Closed)(\\s+kl\\.\\s*|\\s+[^\\d]{0,14})(\\d{1,2}[:.]\\d{2}|24)/i;
  const hoursContainer =
    main.querySelector('button[data-item-id="oh"]') ||
    main.querySelector('[aria-label*="Åbningstider" i], [aria-label*="Hours" i]') ||
    main;

  let hoursBox = null;
  const walker = document.createTreeWalker(hoursContainer, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    const txt = (node.nodeValue || '').trim();
    if (hoursRegex.test(txt) && node.parentElement && node.parentElement.offsetParent !== null) {
      const range = document.createRange();
      range.selectNodeContents(node);
      const r = range.getBoundingClientRect();
      if (r.width > 20 && r.height > 8) {
        hoursBox = toBox(r, txt, 12, 8);
        break;
      }
    }
  }
  if (!hoursBox) {
    const ohBtn = main.querySelector('button[data-item-id="oh"]');
    if (ohBtn) hoursBox = toBox(ohBtn.getBoundingClientRect(), ohBtn.innerText.trim(), 10, 6);
  }

  let reviewsBox = null;
  const starEl = main.querySelector('span[role="img"][aria-label*="stjerne" i], span[role="img"][aria-label*="star" i]');
  if (starEl) {
    let wrapper = starEl.parentElement;
    if (wrapper && wrapper.parentElement && wrapper.parentElement.getBoundingClientRect().width < 340) {
      wrapper = wrapper.parentElement;
    }
    if (wrapper) {
      reviewsBox = toBox(wrapper.getBoundingClientRect(), wrapper.innerText.replace(/\\s+/g, ' ').trim(), 12, 8);
    }
  }

  const hasReviewsTab = Boolean(
    document.querySelector('button[role="tab"][aria-label*="Anmeldelser" i], button[role="tab"][aria-label*="Reviews" i]')
  );

  return {
    title: (main.querySelector('h1')?.innerText || '').trim(),
    hoursBox,
    reviewsBox,
    hasReviewsTab,
  };
})();
"""

EXTRACT_UNANSWERED_REVIEW_JS = """
(() => {
  const dpr = window.devicePixelRatio || 2;
  const cards = [...document.querySelectorAll('div[data-review-id]')];
  const samples = [];
  let firstUnanswered = null;

  for (const card of cards) {
    const txt = (card.innerText || '').trim();
    if (!txt) continue;
    const hasOwnerReply = /(Svar fra ejeren|Response from the owner)/i.test(txt);
    if (hasOwnerReply) continue;
    const lines = txt.split('\\n').map(l => l.trim()).filter(Boolean);
    const author = lines[0] || 'Customer';
    const excerpt = lines.slice(1).join(' ').slice(0, 260);
    samples.push({ author, rating: null, relative_date: null, excerpt });
    if (!firstUnanswered) {
      firstUnanswered = card;
    }
  }

  let unansweredBox = null;
  if (firstUnanswered) {
    firstUnanswered.scrollIntoView({ block: 'center', behavior: 'instant' });
    const r = firstUnanswered.getBoundingClientRect();
    if (r.width > 20 && r.height > 20) {
      const x = Math.max(0, r.left - 8);
      const y = Math.max(0, r.top - 8);
      const w = Math.min(window.innerWidth - x, r.width + 16);
      const h = Math.min(window.innerHeight - y, r.height + 16);
      unansweredBox = {
        x: Math.round(x * dpr),
        y: Math.round(y * dpr),
        width: Math.max(1, Math.round(w * dpr)),
        height: Math.max(1, Math.round(h * dpr)),
        viewport_width: window.innerWidth,
        viewport_height: window.innerHeight,
        dpr,
        norm: {
          x: +(x / window.innerWidth).toFixed(4),
          y: +(y / window.innerHeight).toFixed(4),
          width: +Math.min(1, w / window.innerWidth).toFixed(4),
          height: +Math.min(1, h / window.innerHeight).toFixed(4),
        },
        matched_text: samples[0]?.excerpt || null,
      };
    }
  }
  return { unansweredBox, samples: samples.slice(0, 3), unansweredCount: samples.length };
})();
"""


def slugify_danish(text: str) -> str:
    s = text.strip().lower()
    s = s.replace("æ", "ae").replace("ø", "oe").replace("å", "aa")
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    if not s:
        raise ValueError("Company name must include letters or digits")
    return s[:60].rstrip("-")


def assert_safe_public_url(raw_url: str) -> str:
    """SSRF guard: allow only public http/https URLs (IDN-normalized)."""
    cleaned = raw_url.strip()
    if not cleaned.startswith(("http://", "https://")):
        cleaned = f"https://{cleaned}"
    parsed = urlparse(cleaned)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise ValueError(f"Invalid URL: {raw_url}")

    ascii_host = idna.encode(parsed.hostname).decode("ascii")
    if ascii_host.lower() in ("localhost", "127.0.0.1", "::1"):
        raise ValueError(f"SSRF Guard blocked localhost: {raw_url}")

    try:
        ip = ipaddress.ip_address(ascii_host)
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved:
            raise ValueError(f"SSRF Guard blocked private IP: {ascii_host}")
    except ValueError as err:
        if "SSRF Guard" in str(err):
            raise
        # Hostname, not raw IP — check DNS resolution if available
        try:
            resolved = socket.gethostbyname(ascii_host)
            ip = ipaddress.ip_address(resolved)
            if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved:
                raise ValueError(f"SSRF Guard blocked resolved private IP {resolved}")
        except OSError:
            pass

    netloc = ascii_host if parsed.port is None else f"{ascii_host}:{parsed.port}"
    return urlunparse((parsed.scheme, netloc, parsed.path, parsed.params, parsed.query, parsed.fragment))


def classify_website(url: str | None) -> Literal["own_domain", "facebook_only", "directory", "missing"]:
    if not url or not url.strip():
        return "missing"
    host = (urlparse(url if "://" in url else "https://" + url).hostname or "").lower()
    if host in ("facebook.com", "fb.com") or host.endswith((".facebook.com", ".fb.com")):
        return "facebook_only"
    if any(host == d or host.endswith("." + d) for d in SOCIAL_OR_DIRECTORY_HOSTS):
        return "directory"
    return "own_domain"


def with_maps_locale(gbp_url: str, locale: Literal["da", "en"]) -> str:
    parsed = urlparse(gbp_url)
    query = dict(parse_qsl(parsed.query, keep_blank_values=True))
    query["hl"] = locale
    query["gl"] = "dk"
    return urlunparse(parsed._replace(query=urlencode(query)))


def parse_closing_time(hours_text: str | None) -> tuple[str | None, Literal["open", "closed", "24h", "missing"]]:
    if not hours_text:
        return None, "missing"
    lower = hours_text.lower()
    if re.search(r"24 (?:hours|timer)|døgnåbent", lower):
        return "24:00", "24h"
    if re.search(r"\b(lukket|closed|opens|åbner)\b", lower) and not re.search(r"lukker|closes", lower):
        return None, "closed"
    match = re.search(r"(?:lukker|closes)\s*(?:kl\.?|at)?\s*(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?", lower)
    if match:
        hour, minute, suffix = match.groups()
        hour = int(hour)
        if suffix:
            hour = hour % 12 + (12 if suffix == "pm" else 0)
        if hour < 24 and int(minute or 0) < 60:
            return f"{hour:02d}:{minute or '00'}", "open"
    return None, "missing"


def parse_rating_and_count(reviews_text: str | None) -> tuple[float | None, int | None]:
    if not reviews_text:
        return None, None
    rating_m = re.search(r"([1-5][.,]\d)", reviews_text)
    rating = float(rating_m.group(1).replace(",", ".")) if rating_m else None
    count_m = re.search(r"\((\d[\d.,\s]*)\)", reviews_text)
    count = int(re.sub(r"[^\d]", "", count_m.group(1))) if count_m else None
    return rating, count


def extract_html_facts(html: str) -> dict[str, object]:
    tree = BeautifulSoup(html, "html.parser")
    text = tree.body.get_text(separator=" ", strip=True) if tree.body else ""

    cvr_match = re.search(r"CVR(?:[-.\s]*(?:nr\.?|nummer))?[:\s]*(\d{8})", text, re.IGNORECASE)
    phone_text = text.replace(cvr_match.group(0), "") if cvr_match else text
    phone_match = re.search(r"(?<!\d)(?:\+45\s*)?(\d{2}\s?\d{2}\s?\d{2}\s?\d{2})(?!\d)", phone_text)
    email_match = re.search(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", text)

    headings = [
        node.get_text(strip=True)
        for node in tree.select("h2, h3")
        if 3 <= len(node.get_text(strip=True)) <= 48
    ]
    services = list(dict.fromkeys(headings))[:8]
    return {
        "cvr": cvr_match.group(1) if cvr_match else None,
        "phone": phone_match.group(0).strip() if phone_match else None,
        "email": email_match.group(0).strip() if email_match else None,
        "services": services,
    }


def pick_recommended_angle(closing_time: str | None, review_count: int | None, unanswered_count: int | None) -> int:
    if closing_time and closing_time <= "17:00":
        return 1  # 16:00 Closing-Time Mismatch (default winner)
    if unanswered_count and unanswered_count >= 2:
        return 2  # Unanswered Google Reviews
    if review_count is not None and review_count < 15:
        return 3  # Strong Craft, Quiet Google Profile
    return 1


def build_part1_script(
    prospect_name: str,
    company_name: str,
    closing_time: str | None,
    verified_maps_rank: int | None,
) -> str:
    if not closing_time or closing_time == "24:00":
        return f"Hi {prospect_name}, we put this demo together for {company_name}. Let's take a quick look."
    closing_label = closing_time
    rank_clause = (
        f"you're sitting at position #{verified_maps_rank} on Maps, and "
        if verified_maps_rank and verified_maps_rank > 5
        else ""
    )
    return (
        f"Hi {prospect_name}, I'm Gagan — and before reaching out, I built a live working system for "
        f"{company_name} right below this video. The reason I even looked at your Google profile this "
        f"morning is simple — even when someone recommends your business, the first thing a homeowner "
        f"does is look you up on Google. And don't worry, we're not some SEO agency or marketing firm "
        f"trying to sell you ads or leads. Right here on your profile, {rank_clause}it says you close at "
        f"{closing_label}. That's like locking the shop door right when the street gets busiest."
    )


def _to_bbox(raw: dict | None) -> BBox | None:
    if not raw or not isinstance(raw, dict):
        return None
    try:
        return BBox(
            x=int(raw["x"]),
            y=int(raw["y"]),
            width=int(raw["width"]),
            height=int(raw["height"]),
            viewport_width=int(raw["viewport_width"]),
            viewport_height=int(raw["viewport_height"]),
            dpr=float(raw["dpr"]),
            norm=NormalizedRect(**raw["norm"]),
            matched_text=raw.get("matched_text"),
        )
    except Exception:
        return None


def _seed_google_consent(context) -> None:
    cookies = []
    for domain in (".google.com", ".google.dk"):
        cookies.append(
            {
                "name": "SOCS",
                "value": "CAISHAgBEhJnd3NfMjAyNDA4MTUtMF9SQzIaAmRhIAEaBgiA_LyaBg",
                "domain": domain,
                "path": "/",
                "secure": True,
                "httpOnly": False,
                "sameSite": "Lax",
            }
        )
    context.add_cookies(cookies)


def _dismiss_google_consent_if_present(page) -> None:
    if "consent.google." not in page.url:
        return
    selectors = [
        'form[action*="consent.google.com/save"] button[type="submit"]',
        'button[aria-label*="Accepter alle" i]',
        'button[aria-label*="Accept all" i]',
        'button:has-text("Accepter alle")',
        'button:has-text("Godkend alle")',
        'button:has-text("Accept all")',
    ]
    for sel in selectors:
        btn = page.locator(sel).last
        if btn.count() > 0 and btn.is_visible():
            btn.click()
            page.wait_for_load_state("domcontentloaded", timeout=15_000)
            return


def maps_photo_urls(page):
    """Only inspect the active listing, excluding reviews, avatars and map tiles."""
    return page.evaluate(r"""
    () => {
      const root = document.querySelector('div[role="main"]');
      if (!root) return [];
      const urls = new Set();
      for (const el of root.querySelectorAll('img, [style*="background-image"]')) {
        if (el.closest('[data-review-id], [role="feed"], [data-reviewer-id]')) continue;
        const src = el.currentSrc || el.src ||
          getComputedStyle(el).backgroundImage.match(/url\(["']?([^"')]+)/)?.[1];
        if (!src || !/^https:\/\/lh[0-9]+\.googleusercontent\.com\/(?:p|gps-cs-s|places)\//i.test(src)) continue;
        urls.add(src.replace(/=(?:w|s|h)\d+[^?]*/, '=w1280'));
      }
      return [...urls].slice(0, 10);
    }
    """)


class CheckedRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return super().redirect_request(req, fp, code, msg, headers, assert_safe_public_url(newurl))


BROWSER_USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)


def download_photo(url, raw):
    safe_url = assert_safe_public_url(url)
    parsed = urlparse(safe_url)
    request = Request(
        safe_url,
        headers={
            "User-Agent": BROWSER_USER_AGENT,
            "Accept": "image/avif,image/webp,image/png,image/jpeg,*/*;q=0.8",
            "Referer": f"{parsed.scheme}://{parsed.netloc}/",
        },
    )
    with build_opener(CheckedRedirect).open(request, timeout=12) as response:
        with raw.open("wb") as out:
            while chunk := response.read(65536):
                if out.tell() + len(chunk) > 12_000_000:
                    raise ValueError("Photo too large")
                out.write(chunk)


def collect_photos(urls, base, folder, assets, seen, source):
    """Fill up to three slots in order, skipping repeated, oversized or blurry files."""
    for url in urls:
        if len(assets) == 3:
            break
        try:
            target = urljoin(base, url)
            with tempfile.TemporaryDirectory(dir=folder) as tmp:
                raw = Path(tmp) / "image"
                download_photo(target, raw)
                if not raw.exists():
                    continue
                with Image.open(raw) as image:
                    if image.width * image.height > 16000000 or min(image.size) < 300:
                        continue
                    digest = hashlib.sha256(image.convert("L").resize((16,16)).tobytes()).digest()
                if digest in seen:
                    continue
                name = f"photo_{len(assets)+1:02d}.webp"
                asset = normalize_photo(raw, folder / name, "photos/" + name)
                if asset:
                    asset.source = source
                    assets.append(asset)
                    seen.add(digest)
        except (ValueError, OSError, Image.DecompressionBombError, KeyError) as error:
            print(f"Skipping {source} photo: {error}", file=sys.stderr)


def scrape_single_prospect(
    *,
    company_name: str,
    prospect_name: str,
    city: str,
    trade: str,
    website_url: str | None,
    gbp_url: str | None,
    out_root: Path,
    profile_dir: Path,
    gbp_lang: Literal["both", "da", "en"] = "both",
    verified_maps_rank: int | None = None,
    headless: bool = True,
) -> ProspectBundle:
    from playwright.sync_api import sync_playwright

    browser_options = {}
    if os.getenv("LOOM_SINGLE") == "1":
        browser_options["args"] = ["--single-process", "--disable-gpu"]
    slug = slugify_danish(company_name)
    out_dir = out_root / slug
    photos_dir = out_dir / "photos"
    out_dir.mkdir(parents=True, exist_ok=True)
    photos_dir.mkdir(parents=True, exist_ok=True)

    safe_website: str | None = None
    website_status = classify_website(website_url)
    ssl_valid: bool | None = None
    if website_url and website_status == "own_domain":
        safe_website = assert_safe_public_url(website_url)
    safe_gbp = assert_safe_public_url(gbp_url) if gbp_url and gbp_url.strip() else None

    sharpness_scores: dict[str, float] = {}
    site_hero_rel: str | None = None
    site_contact_rel: str | None = None
    logo_rel: str | None = None
    accent_hex = "#1D4ED8"
    heading_font = "Inter"
    body_font = "Inter"
    html_facts: dict[str, object] = {"cvr": None, "phone": None, "email": None, "services": []}
    normalized_photos = []

    gbp_captures: dict[Literal["da", "en"], GBPLocaleCapture] = {}
    rating: float | None = None
    review_count: int | None = None
    unanswered_count: int | None = None
    closing_time: str | None = None
    hours_state: Literal["open", "closed", "24h", "missing"] = "missing"
    unanswered_samples: list[UnansweredReview] = []

    photo_hashes = set()
    with sync_playwright() as p:
        if not Path(p.chromium.executable_path).exists():
            browser_options["channel"] = "chrome"
        # 1. Website capture in a clean, isolated context (keeps Google profile clean)
        if safe_website and website_status == "own_domain":
            browser = p.chromium.launch(headless=headless, **browser_options)
            site_ctx = browser.new_context(
                viewport=VIEWPORT,
                device_scale_factor=DPR,
                locale="da-DK",
                reduced_motion="reduce",
            )
            page = site_ctx.new_page()
            try:
                response = page.goto(safe_website, wait_until="domcontentloaded", timeout=30_000)
                if not response or not response.ok:
                    raise ValueError("Homepage unavailable")
                ssl_valid = page.url.startswith("https://")
                page.wait_for_timeout(1500)
                page.evaluate("() => document.fonts.ready")
                page.add_style_tag(content=HIDE_BANNERS_CSS)
                page.evaluate(PURGE_SHADOW_MODALS_JS)

                html_facts = extract_html_facts(page.content())
                # Trigger lazy images while retaining the homepage scroll position.
                page.evaluate("document.querySelectorAll('img[loading=lazy]').forEach(img => img.loading = 'eager')")
                page.wait_for_timeout(450)
                brand_raw = page.evaluate(EXTRACT_SITE_BRAND_JS)

                if brand_raw.get("rankedAccents"):
                    accent_hex = brand_raw["rankedAccents"][0]
                elif brand_raw.get("themeMeta") and re.match(r"^#[0-9A-Fa-f]{6}$", brand_raw["themeMeta"]):
                    accent_hex = brand_raw["themeMeta"].upper()

                heading_font = (brand_raw.get("headingFont") or "Inter").split(",")[0].strip(" '\" ")
                body_font = (brand_raw.get("bodyFont") or "Inter").split(",")[0].strip(" '\" ")

                if brand_raw.get("logoSvg"):
                    logo_path = out_dir / "logo.svg"
                    logo_path.write_text(brand_raw["logoSvg"], encoding="utf-8")
                    logo_rel = "logo.svg"

                hero_path = out_dir / "site_hero.png"
                page.screenshot(path=str(hero_path), animations="disabled", caret="hide")
                site_hero_rel = "site_hero.png"
                sharpness_scores[site_hero_rel] = round(compute_laplacian_sharpness(hero_path), 1)

                contact_url = brand_raw.get("contactUrl")
                if contact_url:
                    try:
                        def site_host(url):
                            return (urlparse(url).hostname or "").lower().removeprefix("www.")
                        contact_url = urljoin(safe_website, contact_url)
                        if site_host(contact_url) != site_host(safe_website):
                            raise ValueError("External contact page")
                        response = page.goto(contact_url, wait_until="domcontentloaded", timeout=20_000)
                        if not response or not response.ok or site_host(page.url) != site_host(safe_website):
                            raise ValueError("No usable company contact page")
                        page.wait_for_timeout(1200)
                        page.add_style_tag(content=HIDE_BANNERS_CSS)
                        page.evaluate(PURGE_SHADOW_MODALS_JS)
                        contact_path = out_dir / "site_contact.png"
                        page.screenshot(path=str(contact_path), animations="disabled", caret="hide")
                        site_contact_rel = "site_contact.png"
                        sharpness_scores[site_contact_rel] = round(compute_laplacian_sharpness(contact_path), 1)
                    except Exception:
                        pass

                collect_photos(brand_raw.get("photos", []), safe_website, photos_dir,
                               normalized_photos, photo_hashes, "website")
            except Exception as error:
                print(f"Website capture failed: {error}", file=sys.stderr)
                if not site_hero_rel:
                    website_status = "unreachable"
            finally:
                page.close()
                site_ctx.close()
                browser.close()

        # 2. Google Business Profile capture in a warmed persistent Chrome context
        if safe_gbp:
            profile_dir.mkdir(parents=True, exist_ok=True)
            gbp_ctx = p.chromium.launch_persistent_context(
                user_data_dir=str(profile_dir),
                headless=headless,
                **browser_options,
                viewport=VIEWPORT,
                device_scale_factor=DPR,
                locale="da-DK",
                reduced_motion="reduce",
            )
            _seed_google_consent(gbp_ctx)
            locales: list[Literal["da", "en"]] = (
                ["da", "en"] if gbp_lang == "both" else [gbp_lang]
            )
            try:
                for loc in locales:
                    page = gbp_ctx.new_page()
                    try:
                        target_url = with_maps_locale(safe_gbp, loc)
                        page.goto(target_url, wait_until="domcontentloaded", timeout=30_000)
                        _dismiss_google_consent_if_present(page)
                        page.wait_for_selector('div[role="main"] h1', timeout=15_000)
                        page.wait_for_timeout(1800)

                        extracted = page.evaluate(EXTRACT_GBP_BBOX_JS)
                        gbp_png_name = f"gbp_card_{loc}.png"
                        gbp_png_path = out_dir / gbp_png_name
                        page.screenshot(path=str(gbp_png_path), animations="disabled", caret="hide")
                        sharpness_scores[gbp_png_name] = round(compute_laplacian_sharpness(gbp_png_path), 1)

                        h_box = _to_bbox(extracted.get("hoursBox"))
                        r_box = _to_bbox(extracted.get("reviewsBox"))
                        h_text = h_box.matched_text if h_box else None
                        r_text = r_box.matched_text if r_box else None

                        if closing_time is None and h_text:
                            closing_time, hours_state = parse_closing_time(h_text)
                        if rating is None and r_text:
                            rating, review_count = parse_rating_and_count(r_text)

                        unans_png_name: str | None = None
                        unans_box: BBox | None = None
                        has_reviews_tab = bool(extracted.get("hasReviewsTab"))
                        if len(normalized_photos) < 3:
                            collect_photos(maps_photo_urls(page), page.url, photos_dir,
                                           normalized_photos, photo_hashes, "gbp")

                        if has_reviews_tab:
                            tab = page.locator(
                                'button[role="tab"][aria-label*="Anmeldelser" i], button[role="tab"][aria-label*="Reviews" i]'
                            ).first
                            if tab.count() > 0 and tab.is_visible():
                                tab.click()
                                page.wait_for_timeout(1800)
                                unans = page.evaluate(EXTRACT_UNANSWERED_REVIEW_JS)
                                unans_box = _to_bbox(unans.get("unansweredBox"))
                                if unans_box is not None:
                                    unans_png_name = f"gbp_unanswered_{loc}.png"
                                    page.screenshot(
                                        path=str(out_dir / unans_png_name),
                                        animations="disabled",
                                        caret="hide",
                                    )
                                if unanswered_count is None and unans.get("unansweredCount") is not None:
                                    unanswered_count = int(unans["unansweredCount"])
                                if not unanswered_samples and unans.get("samples"):
                                    unanswered_samples = [
                                        UnansweredReview(**s) for s in unans["samples"][:3]
                                    ]

                        gbp_captures[loc] = GBPLocaleCapture(
                            locale=loc,
                            screenshot=gbp_png_name,
                            hours_bbox=h_box,
                            reviews_bbox=r_box,
                            unanswered_screenshot=unans_png_name,
                            unanswered_bbox=unans_box,
                            hours_text=h_text,
                            reviews_text=r_text,
                            maps_limited_view=(not has_reviews_tab) and bool(review_count),
                        )
                    except Exception as error:
                        print(f"Google profile {loc} capture incomplete: {error}", file=sys.stderr)
                    finally:
                        page.close()
            finally:
                gbp_ctx.close()

    recommended_angle = pick_recommended_angle(closing_time, review_count, unanswered_count)
    include_rank = bool(verified_maps_rank and verified_maps_rank > 5)

    bundle = ProspectBundle(
        meta=Meta(slug=slug, scraped_at=datetime.now(timezone.utc)),
        company=Company(
            name=company_name,
            domain=urlparse(safe_website).hostname if safe_website else None,
            website_url=safe_website,
            website_status=website_status,
            ssl_valid=ssl_valid,
            city=city,
            trade=trade,
            phone=html_facts["phone"] if isinstance(html_facts["phone"], str) else None,
            email=html_facts["email"] if isinstance(html_facts["email"], str) else None,
            cvr_if_found=html_facts["cvr"] if isinstance(html_facts["cvr"], str) else None,
            services=html_facts["services"] if isinstance(html_facts["services"], list) else [],
        ),
        brand=Brand(
            accent_hex=accent_hex,
            logo_file=logo_rel,
            heading_font=heading_font,
            body_font=body_font,
        ),
        gbp=GBPData(
            url=safe_gbp,
            rating=rating,
            review_count=review_count,
            unanswered_count=unanswered_count,
            closing_time=closing_time,
            hours_state=hours_state,
            verified_maps_rank=verified_maps_rank,
            captures=gbp_captures,
            unanswered_samples=unanswered_samples,
        ),
        assets=Assets(
            site_hero=site_hero_rel,
            site_contact=site_contact_rel,
            sharpness_scores=sharpness_scores,
            photos=normalized_photos,
        ),
        loom_config=LoomConfig(
            recommended_angle=recommended_angle,
            include_maps_rank_line=include_rank,
            part1_script_filled=build_part1_script(
                prospect_name, company_name, closing_time, verified_maps_rank
            ),
        ),
    )

    bundle_path = out_dir / "prospect_bundle.json"
    bundle_path.write_text(bundle.model_dump_json(indent=2), encoding="utf-8")
    print(f"Wrote {bundle_path}: homepage={bool(site_hero_rel)}, "
          f"profile={list(gbp_captures)}, usable photos={len(normalized_photos)}")
    return bundle


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Scalix Elite lightweight Windows 11/macOS prospect scraper"
    )
    parser.add_argument("--csv", type=Path, help="Batch CSV file with prospect rows")
    parser.add_argument("--name", help="Company name (single mode)")
    parser.add_argument("--prospect", default="there", help="Owner first name")
    parser.add_argument("--city", default="Denmark", help="City")
    parser.add_argument("--trade", default="Residential Construction", help="Trade")
    parser.add_argument("--website", help="Direct website URL")
    parser.add_argument("--gbp", help="Direct Google Business Profile URL")
    parser.add_argument("--maps-rank", type=int, default=None, help="Optional verified Maps rank")
    parser.add_argument("--gbp-lang", choices=["both", "da", "en"], default="both")
    parser.add_argument("--out", type=Path, default=Path("public/prospect"))
    parser.add_argument("--profile-dir", type=Path, default=Path(".chrome-gbp-profile"))
    parser.add_argument("--headed", action="store_true", help="Show Chrome window (useful for first consent warm-up)")
    args = parser.parse_args()

    if args.csv:
        with args.csv.open("r", encoding="utf-8-sig", newline="") as f:
            rows = list(csv.DictReader(f))
        for i, row in enumerate(rows, start=1):
            print(f"\n[{i}/{len(rows)}] Scraping {row['company_name']}...")
            rank_raw = (row.get("verified_maps_rank") or "").strip()
            scrape_single_prospect(
                company_name=row["company_name"].strip(),
                prospect_name=(row.get("prospect_name") or "there").strip(),
                city=(row.get("city") or "Denmark").strip(),
                trade=(row.get("trade") or "Residential Construction").strip(),
                website_url=(row.get("website_url") or "").strip() or None,
                gbp_url=(row.get("gbp_url") or "").strip() or None,
                out_root=args.out,
                profile_dir=args.profile_dir,
                gbp_lang=args.gbp_lang,
                verified_maps_rank=int(rank_raw) if rank_raw.isdigit() else None,
                headless=not args.headed,
            )
            gc.collect()
            if i < len(rows):
                time.sleep(5)
        return

    if not args.name:
        parser.error("Provide either --csv <file> or --name <company_name>")

    result = scrape_single_prospect(
        company_name=args.name,
        prospect_name=args.prospect,
        city=args.city,
        trade=args.trade,
        website_url=args.website,
        gbp_url=args.gbp,
        out_root=args.out,
        profile_dir=args.profile_dir,
        gbp_lang=args.gbp_lang,
        verified_maps_rank=args.maps_rank,
        headless=not args.headed,
    )
    if (args.website or args.gbp) and not (result.assets.site_hero or result.gbp.captures):
        parser.exit(1, "No usable capture. Check network access and the supplied links.\n")


if __name__ == "__main__":
    main()
