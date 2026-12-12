# ReactOnBlogger

A React SPA hosted inside a Blogger theme. Vite builds hashed JS/CSS; assets are served from jsDelivr via the `svil` branch. The theme runs a tiny inline bootstrap that reads `version.json`, then loads JS/CSS from a **commit-pinned** CDN URL so releases stay fresh without rewriting the theme.

## Features

- **Home (`/`)** — scrapes posts from a Blogger HTML page (`internal` source) with older-page pagination
- **Follow (`/source/external`)** — loads posts from followed blogs through a Google Apps Script proxy (Blogger API key stays server-side)
- Virtualized feed, image gallery modal, collapsible nav

## Stack

React 19 · TypeScript · Vite 8 · Tailwind · React Router · Vitest

## Quick start

```bash
npm install
npm run dev
```

Open the Vite URL (usually `http://localhost:5173`).

### Local config

Create gitignored files (never commit these):

**`.env`** — deploy helpers only:

| Variable | Used by |
| --- | --- |
| `IMPLEMENTATION_ID` | `app-script-deploy` (existing Apps Script web-app deployment id) |

**`hiddenEnv.json`** — used at runtime in development:

```json
{
  "APPS_SCRIPT_URL": "https://script.google.com/macros/s/.../exec"
}
```

Optional Vite env overrides / `#HiddenEnv` keys:

| Variable | Purpose |
| --- | --- |
| `VITE_MAIN_POST_SOURCE_URL` | HTML page to scrape (defaults to `examplePostSource.html`) |
| `VITE_APPS_SCRIPT_URL` | Overrides `APPS_SCRIPT_URL` from `hiddenEnv.json` |
| `VITE_AUTHOR_MAP_URL` / `AUTHOR_MAP_URL` | Permalink of the `NO_SHOW` post with `#author_details_json` (numeric label → author name) |
| `VITE_AUTHOR_MAP_POST_ID` / `AUTHOR_MAP_POST_ID` | That post’s Blogger id — excluded from the feed (label `NO_SHOW` is also excluded) |

In production, the same values are injected into a `#HiddenEnv` element in the Blogger theme (`data-info` JSON). Nothing secret belongs there — only public URLs.

Site-meta post body (`#author_details_json`) is structured JSON:

```json
{
  "updated": "2026-12-12",
  "authors": [{ "label": "61", "name": "SomeAuthor", "count": 4, "latest": "2022-10-15" }],
  "nav": {
    "fav": [{ "title": "Pixiv FAV", "labels": ["Pixiv", "FAV"], "count": 10 }],
    "new": [{ "title": "ALL New", "labels": ["NEW"], "count": 15 }],
    "type": [{ "title": "Pixiv", "labels": ["Pixiv"], "count": 10 }]
  }
}
```

`authors` drive first-label display names; `nav` fills the FAV / NEW / Type dropdowns in the top bar (`/?label=…` AND filters). A legacy flat `{ "61": "Name" }` document is still accepted for authors only.

**Local / offline:** `npm run dev` defaults the feed to `examplePostSource.html` and site meta to [`public/exampleAuthorMap.html`](public/exampleAuthorMap.html). Override with `VITE_AUTHOR_MAP_URL` only when you want the live Blogger post.

## Architecture

```
src/main.tsx
  └─ registerService('internal' | 'external')
src/App.tsx
  └─ PostsContainer → getService(source)
       ├─ internal  → fetch HTML → bloggerHtmlParser
       └─ external  → Apps Script proxy → Blogger API
src/shared/config.ts
  ├─ DEV  → hiddenEnv.json + VITE_*
  └─ PROD → #HiddenEnv[data-info]
```

CDN load path (production theme):

```
theme bootstrap
  → GET ...@svil/dist/version.json   (purged on each git-deploy)
  → load ...@<commit>/dist/<hashed js|css>
```

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite dev server |
| `npm run build` | Typecheck + production build into `dist/` (emits `version.json`) |
| `npm test` | Vitest (parsers, registry, image utils) |
| `npm run lint` | ESLint |
| `npm run git-deploy` | Push `dist/` to `svil` + purge jsDelivr `version.json` |
| `npm run complete-deploy` | `build` → `git-deploy` |
| `npm run app-script-deploy` | `clasp push` + update existing web-app deployment |
| `npm run theme-build` | Write `resources/toDeploy.html` for manual Blogger paste/upload (`theme-deploy` is an alias) |

## Deploy (normal release)

```bash
npm run complete-deploy
```

1. Build writes hashed `index.*.js` / `index.*.css` and `dist/version.json`.
2. `git-deploy` pushes an asset commit, then a pointer commit whose `version.json` names that asset commit SHA.
3. Purges `https://purge.jsdelivr.net/gh/ptova/ReactOnBlogger@svil/dist/version.json` so the branch pointer flips immediately.

No theme edit and no Google session cookies are required for day-to-day app releases.

### One-time theme bootstrap

```bash
npm run theme-build
```

That writes [`resources/toDeploy.html`](resources/toDeploy.html) (template + `hiddenEnv.json`). Paste/upload it once in Blogger (Theme → Edit HTML or Restore). Later app releases only need `complete-deploy`.

## Apps Script (clasp)

Requires a one-time machine setup:

```bash
npm i -g @google/clasp
clasp login
```

Then:

```bash
npm run app-script-deploy
```

Uses OAuth (`~/.clasprc.json`), not browser cookies. Keeps the existing deployment id from `IMPLEMENTATION_ID` so the `/macros/s/.../exec` URL stays stable.

See [`resources/apps-script/README.md`](resources/apps-script/README.md) for ScriptProperties and first-time web-app setup.

## Security (high level)

- Keep `.env` and `hiddenEnv.json` gitignored (and preferably in `.cursorignore`).
- Do not put API keys or cookies in `#HiddenEnv` or in the built JS bundle.
- Prefer ScriptProperties for Apps Script secrets; set `ALLOWED_ORIGINS` in production.
- Prefer `clasp` for script updates; theme changes are manual via `theme-build` output.

## Project layout

```
src/                 React app
resources/
  template.html      Blogger theme shell (inline CDN bootstrap)
  apps-script/       Proxy web app (clasp) + docs
  toDeploy.html      Generated theme payload (`theme-build`, gitignored)
scripts/             git / theme / Apps Script deploy helpers
public/              Dev sample HTML (not copied into production build)
dist/                Build output (served via jsDelivr on svil)
```
