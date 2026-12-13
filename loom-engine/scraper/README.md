# Scalix Elite Prospect Scraper (Windows 11 Ready · $0 Local Stack)

Lightweight local Python scraper using `patchright` (system Chrome, single tab at a time) + `Pillow` + `opencv-python-headless` + `pydantic` v2. Captures 2x Retina screenshots of each contractor's website and Google Business Profile (in both **Danish** and **English**) with exact `hours_bbox`, `reviews_bbox`, and `unanswered_bbox` coordinates for Remotion v4.

## 1. One-Time Setup on Windows 11 (PowerShell)

```powershell
cd loom-engine\scraper
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
patchright install chrome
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
