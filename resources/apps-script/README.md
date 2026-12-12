# Apps Script: Blogger API Proxy

This script replaces the client-side Blogger API calls with a server-side proxy,
keeping `BLOGGER_API_KEY` and `FOLLOWED_BLOG_IDS` hidden from the browser.

## Day-to-day deploy (clasp)

One-time on each machine:

```bash
npm i -g @google/clasp
clasp login
```

Project files in this folder:

- `Code.js` — proxy implementation
- `appsscript.json` — manifest (web app access)
- `.clasp.json` — `scriptId` (safe to commit)
- `.claspignore` — only push `Code.js` + `appsscript.json`

Set `IMPLEMENTATION_ID` in the repo-root `.env` to your existing web-app deployment id
(so the `/macros/s/.../exec` URL does not change). Then:

```bash
npm run app-script-deploy
```

That runs `clasp push` and `clasp deploy -i "$IMPLEMENTATION_ID"`. OAuth tokens live in
`~/.clasprc.json` — no `__Secure-1PSID` cookies.

## First-time setup

### 1. Create / link the Apps Script project

If the project already exists, `.clasp.json` already has the `scriptId`. Otherwise:

```bash
cd resources/apps-script
clasp create --type webapp --title "ReactOnBlogger proxy"
# or: clasp clone <scriptId>
```

### 2. Set ScriptProperties (recommended)

In the Apps Script editor console:

```javascript
PropertiesService.getScriptProperties()
    .setProperty('BLOGGER_API_KEY', 'YOUR_API_KEY')
    .setProperty('FOLLOWED_BLOG_IDS', '["BLOG_ID_1","BLOG_ID_2"]')
    .setProperty('ALLOWED_ORIGINS', '["http://localhost:5173","https://yourblog.com"]');
```

Or uncomment the hard-coded fallbacks in `Code.js`.

### 3. Create the initial web-app deployment

- **Deploy > New deployment > Web app**
- **Execute as:** Me
- **Who has access:** Anyone
- Copy the **Web app URL** and the **deployment id** → `IMPLEMENTATION_ID` in `.env`

### 4. Configure the React app

**Development** — `hiddenEnv.json`:

```json
{
  "APPS_SCRIPT_URL": "https://script.google.com/macros/s/.../exec"
}
```

Or:

```
VITE_APPS_SCRIPT_URL=https://script.google.com/macros/s/.../exec
```

**Production** — `#HiddenEnv` `data-info` in the Blogger theme (`npm run theme-build` injects `hiddenEnv.json` into `resources/toDeploy.html` for manual paste).

## Updating config at runtime

ScriptProperties can change without redeploying code:

```javascript
PropertiesService.getScriptProperties()
    .setProperty('FOLLOWED_BLOG_IDS', '["NEW_ID_1","NEW_ID_2"]')
    .setProperty('ALLOWED_ORIGINS', '["http://localhost:5173","https://yourblog.com"]');
```

## Origin restriction (CORS guard)

The React app sends `?origin=<window.location.origin>` with every request. The server
checks it against `ALLOWED_ORIGINS`. If the list is empty, all origins are allowed.

This is defense-in-depth — the query parameter can be spoofed — but it stops casual
scrapers. Set `ALLOWED_ORIGINS` to your site URL(s) in production.

## Caching

The script fetches followed blogs in parallel (`UrlFetchApp.fetchAll`), with Apps Script
`CacheService` for repeated date windows. The React app also keeps an in-memory cache.

## Limits

- 20,000 URL Fetch calls/day (enough for personal use)
- 6 min execution per invocation
- 50 MB response data
