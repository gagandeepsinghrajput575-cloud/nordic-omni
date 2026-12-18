# Scalix Elite Prospect Scraper (macOS and Windows)

Lightweight local Python scraper using `playwright` (one browser at a time) + `Pillow` + `opencv-python-headless` + `pydantic` v2. Captures 2x Retina screenshots of each contractor's website and Google Business Profile (in both **Danish** and **English**) with exact `hours_bbox`, `reviews_bbox`, and `unanswered_bbox` coordinates for Remotion v4.

## Mac setup from the repository root

```sh
python3 -m pip install -r loom-engine/scraper/requirements.txt
python3 -m playwright install chromium
```

Use the Mac commands in `web/docs/sms.md` for rendering. The scraper fills up to three slots with homepage images first, then visible Google listing photos. Check the selected photos before outreach. Failed or limited pages may produce a partial bundle. The manifest records the origin of each photo.

## 1. One-Time Setup on Windows 11 (PowerShell)

```powershell
cd loom-engine\scraper
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python -m playwright install chromium
```

## 2. First Run (Warm Up Google Consent Once)

Run your first prospect with `--headed` once so Google stores a genuine EU consent cookie inside `.chrome-gbp-profile` (future runs stay headless and clean):

```powershell
python scrape_prospect.py `
  --name "Aarhus Tømrer ApS" `
  --prospect "Morten" `
  --city "Aarhus" `
  --trade "Carpenter" `
  --website "https://example.dk" `
  --gbp "https://www.google.com/maps/place/..." `
  --gbp-lang both `
  --headed
```

## 3. Daily Batch Mode (CSV)

Copy `prospects.sample.csv` to `prospects.csv`, fill your direct links, and run:

```powershell
python scrape_prospect.py --csv prospects.csv --gbp-lang both
```

Outputs land cleanly in `public\prospect\<slug>\`:
- `prospect_bundle.json` (strictly validated Pydantic v2 contract for Remotion + seeder)
- `site_hero.png`, `site_contact.png`, `logo.svg`
- `gbp_card_da.png`, `gbp_card_en.png` (plus `gbp_unanswered_da.png` / `gbp_unanswered_en.png`)
- `photos\photo_01.webp` … (EXIF-oriented, Haar face-safe cropped, Laplacian blur-filtered)

## 4. Run Unit Tests

```powershell
python -m unittest test_scraper.py -v
```
