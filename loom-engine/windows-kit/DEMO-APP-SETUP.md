# Running the Scalix demo app on this PC

The renderer is self-contained, but **Demo setup** and **App capture** are not: they drive the Scalix web app with a real login. Without that app, a new company can be scraped but gets no demo workspace, no app screenshots, no `render_props.json`, and therefore no personalized video.

If the app already runs on a Google Cloud VM, skip to [Hosted on a Google Cloud VM](#hosted-on-a-google-cloud-vm-no-local-app). Otherwise run it locally first.

## 1. Copy the project

Copy the repository (at least `web/`, `db/`, `shared/`, `clients/` and the root package files) to this PC, for example `C:\Scalix\app`. The render kit can stay in its own folder.

## 2. Install the prerequisites

- Node.js 24 LTS
- PostgreSQL 17
- Python 3.12 (already needed by the render kit)

## 3. Create the database

Create a database and an application role, then apply the migrations **in filename order** with `psql -v ON_ERROR_STOP=1` from `db/migrations` (see `DEPLOYMENT.md` in the repository for the exact commands). The app role (`omni_app`) is subject to row-level security; the owner connection is only for login lookup and webhooks.

## 4. Configure the web app

```bat
copy web\.env.example web\.env.local
```

Set at least:

```dotenv
NEXT_PUBLIC_APP_URL=http://localhost:3111
DATABASE_URL=postgres://omni_app:...@127.0.0.1:54330/nordic_omni
DATABASE_ADMIN_URL=postgres://postgres@127.0.0.1:54330/nordic_omni
SESSION_SECRET=<64 random hex chars>
# Needed for the AI knowledge compile:
DEEPSEEK_API_KEY=...
```

`NEXT_PUBLIC_APP_URL` must be `http://localhost:3111`, because the capture scripts open the offer and review links directly and only accept loopback addresses. The public URL used in the YouTube description is a separate setting in the render board.

## 5. Build and start on port 3111

```bat
cd web
npm ci
npm run build
npx next start -p 3111
```

Open `http://localhost:3111`. Keep this terminal running while the board captures screens.

## 6. Agency login and demo workspace

- Use the agency operator account you already use on the Mac (same database), or create one through the app's normal account flow.
- The demo workspace is created by the board's Demo stage. It first tries the one-call seed (`POST /api/agency/demo-seed`); if that endpoint is not available it falls back to `/agency/clients/new`, which needs the `DEMO_OWNER_*` variables.

Put these in `leads.env` next to `Leads.cmd`:

```dotenv
LOOM_EMAIL=...
LOOM_PASSWORD=...
DEMO_OWNER_NAME=...
DEMO_OWNER_PHONE=...
DEMO_OWNER_EMAIL=...
DEMO_INITIAL_PASSWORD=...
```

The board's header pills turn green when `http://localhost:3111` answers and credentials are present.

## 7. Per-lead demo inputs

App capture needs a demo lead, a formal offer and a review link. The board's Demo stage now tries to create them in one call:

1. It logs in with `LOOM_EMAIL` / `LOOM_PASSWORD`.
2. It posts `{ "slug": "<workspace>", "tenantId": "<tenant if known>" }` to `POST {webBaseUrl}/api/agency/demo-seed`.
3. It stores the returned `tenantId`, `leadId`, `offerPath`, `reviewPath` and `demoUrl` on the lead.

The same values are still editable on the board, and **manual values always win**: the seed only fills fields that are empty. If the endpoint is not deployed yet (HTTP 404), unreachable, or returns nothing usable, the Demo stage logs a clear message and continues with the existing manual flow - it never breaks the board.

| Board field | Used as | Filled by the seed | Manual override |
| --- | --- | --- | --- |
| `tenant` | `LOOM_TENANT` | `tenantId` | yes |
| `lead_id` | `LOOM_LEAD` | `leadId` | yes |
| `offer_path` | `LOOM_OFFER_PATH` | `offerPath` | yes |
| `review_path` | `LOOM_REVIEW_PATH` | `reviewPath` | yes |
| `showcase_url` | Client demo link | `demoUrl` | yes |

What remains manual:

- The agency login (`LOOM_EMAIL`, `LOOM_PASSWORD`) and, only for the legacy workspace-create path, `DEMO_OWNER_*`.
- Knowledge review and approval in `/agency/clients/<tenant>` unless the board's auto-approve option is ticked.
- Any value the seed endpoint does not return; paste it into the board as before. `POST /api/quotes/offers` (`offerUrl`) and `POST /api/review/token` (`reviewUrl`) can still mint them by hand.

The YouTube description always uses the client demo URL: `demoUrl` (or `/showcase/<slug>` from `publicBaseUrl`). An agency-preview URL is ignored and rejected, never uploaded.

## 8. Real lead links

The scraper needs a real source per company:

```csv
company_name,prospect_name,city,trade,website_url,gbp_url
Firma ApS,Morten,Odense,Tømrer,https://firma.dk,https://www.google.com/maps/place/...
```

Without `website_url` or `gbp_url`, a random company has nothing to scrape and ends up reusing the sample assets.

## Hosted on a Google Cloud VM (no local app)

If the Scalix app already runs on a VM, the Windows PC does not need the app files or PostgreSQL. It only needs network access to the VM and the demo login.

1. In `leads.config.json` set the app URL, for example:
   ```json
   {"webBaseUrl": "https://your-app.example.dk",
    "publicBaseUrl": "https://your-app.example.dk"}
   ```
   `webBaseUrl` is used for login and capture; `publicBaseUrl` is the client-facing link written into the YouTube description.
2. On the VM, `NEXT_PUBLIC_APP_URL` should be that same public URL, so minted offer and review links are absolute. When you paste them into the board, paste only the path (`/offer/<token>`, `/review/<token>`).
3. Put the agency login and `DEMO_OWNER_*` values in `leads.env` on the Windows PC. The credentials must exist in the VM's database.
4. Files that still move to Windows: the render kit (already there), the scraped prospect bundle, and the finished MP4. Nothing else.
5. The workflow is then: Windows scrapes → board calls the VM for demo setup and captures → Windows renders → board uploads unlisted to YouTube with the VM demo link in the description.
6. Verify with `curl <webBaseUrl>/` from the Windows PC before a run; the board's Demo app pill does the same check.

## Alternative: keep the app on the Mac

If the Windows PC can reach the Mac over the LAN, the app can stay on the Mac, but the capture scripts currently refuse any non-loopback URL. That would be a deliberate change to `customize_prospect_ui.py` and `outreach_checks.agency()` (allow an explicit host), plus firewall rules. Running the app on the Windows PC is the simpler path.

## Checklist before a full run

1. `http://localhost:3111` opens on the Windows PC.
2. `leads.env` has the demo credentials.
3. The lead has `city`, `trade` and a real `website_url` or `gbp_url`.
4. After Demo setup, `tenant`, `lead_id`, `offer_path`, `review_path` and the client demo link are filled (from the seed or manually).
5. `Leads.cmd` shows the Demo app and Demo credentials pills green.
6. Knowledge for the tenant is approved (or auto-approve is ticked).
