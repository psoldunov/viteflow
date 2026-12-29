# Development

This page explains how the dev server works, what you can do with it, and how to debug when something is off.

## The dev server in one paragraph

`bun dev` starts Vite. A custom Vite plugin (`viteflow/plugin-webflow-proxy.ts`) adds catch-all middleware that:

1. Lets Vite handle requests it knows about (your TypeScript modules, the Vite client, source maps).
2. For everything else, fetches the same path from `webflowStagingUrl` and returns it. If Webflow serves the response as `text/html`, it (a) **strips any `<script ... data-viteflow-bundle ...></script>` tag** from the markup so a previously deployed bundle doesn't run alongside your dev code, and (b) adds the Vite client and a `<script type="module" src="/viteflow/main.ts" data-viteflow></script>` tag before `</body>`.

You navigate around `http://localhost:5173/` exactly as if it were your live Webflow site. Your `/src` code runs on top of it.

## Request flow

```
Browser                Dev server                     Webflow staging
   │                       │                                │
   │  GET /blog/hello      │                                │
   │──────────────────────▶│                                │
   │                       │  Vite middleware: not a known  │
   │                       │  asset → next()                │
   │                       │                                │
   │                       │  Proxy plugin:                 │
   │                       │  GET /blog/hello               │
   │                       │───────────────────────────────▶│
   │                       │                                │
   │                       │◀───────────────────────────────│
   │                       │   200 OK, text/html            │
   │                       │                                │
   │                       │  Add the dev scripts           │
   │  200 OK, text/html    │                                │
   │◀──────────────────────│                                │
   │                       │                                │
   │  GET /viteflow/main.ts│                                │
   │──────────────────────▶│                                │
   │                       │  Vite serves transformed TS    │
   │  200 OK, text/javascript                               │
   │◀──────────────────────│                                │
   │                       │                                │
   │  GET /css/site.css    │                                │
   │──────────────────────▶│                                │
   │                       │  Vite: no match → next()       │
   │                       │  Proxy: GET /css/site.css      │
   │                       │───────────────────────────────▶│
   │                       │◀───────────────────────────────│
   │  200 OK, text/css     │                                │
   │◀──────────────────────│                                │
```

## What gets proxied

Anything Vite cannot serve from your local source tree:

- HTML pages from your Webflow site
- Assets that Webflow references with root-relative paths (`/css/site.css`, `/images/...`)
- `/sitemap.xml`, PDFs and images opened directly, which come through untouched

Redirects are passed to the browser, and a redirect to the staging origin becomes a localhost path, so `/old` to `/new` behaves as in production. When the staging site can't be reached, you get a 502 page with the reason. A redirect to the same path on another origin (`http` to `https`, or a bare domain to `www`) gives a 502 too, naming the origin to set as `webflowStagingUrl`.

Only GET and HEAD requests are proxied, plus the password form described below. Any other POST gets a 404.

What does **not** get proxied (Vite handles directly):

- `/viteflow/main.ts` — your bundle entry, transformed on the fly
- `/src/**/*.ts` — your route modules
- `/@vite/client` — Vite's client script
- `/@id/*`, `/@fs/*`, `/node_modules/.vite/*` — Vite internals
- `/src/**/*.css` — your stylesheets, served by Vite

## Password-protected staging

Open the page, enter the password on Webflow's own form, and carry on. The proxy forwards only that form (`POST /.wf_auth`) and keeps the unlock cookie in memory, so restarting the dev server asks again. Webflow does not document this endpoint.

Private staging that needs a Webflow login (Enterprise) is not supported.

## Reload behavior

Editing a `.ts` file in `src/` or `viteflow/`, or creating or deleting a route file, reloads the page. Your global and route handlers run again on a clean DOM.

CSS edits apply in place without a reload. This is Vite's own behaviour.

### When the dev server restarts

Some changes affect Vite itself instead of the browser runtime:

- You change `viteflow.config.ts` or `vite.config.ts` (the config is part of Vite's setup, not the runtime).
- You install or upgrade Vite plugins.
- You change dependency optimization inputs.

Vite usually restarts or asks you to restart `bun dev` when this happens.

## Console output

The dev server writes to **two places**:

### Terminal (server-side)

- Vite startup banner with the local URL
- Build / reload notifications
- Proxy fetch errors (e.g. if your `webflowStagingUrl` is unreachable)

### Browser console (client-side)

- `[viteflow:global]` and `[viteflow:<route>]` logs from your handlers
- `[viteflow] no route matched for /xyz` warnings
- `[viteflow] handler error in /src/foo.ts` errors
- `[vite] page reload ...` notifications from Vite

Open DevTools → Console to see them.

## Source maps

Inline source maps are enabled in dev. When your handler throws, the stack trace points at the original `.ts` file and line number, not the compiled output.

In production, source maps are emitted as a separate `dist/main.js.map` file. You decide whether to ship it (helpful for error tracking) or strip it (smaller transfer).

## Forms and external links

The proxy does **not** forward form submissions: a POST from `localhost` gets a 404. Intercept the form in dev, or test submissions on the published Webflow URL.

External links (anchors with absolute `https://...` URLs) work normally — they just navigate the browser away from `localhost`.

## CMS-driven URLs

Webflow CMS pages (collection pages) typically have URLs like `/blog/{slug}`. To handle them in viteflow:

```
src/blog/[slug].ts        ← matches every CMS post
```

Visit `http://localhost:5173/blog/any-real-slug`. The proxy fetches the post HTML from Webflow, your handler runs with `params.slug = 'any-real-slug'`.

If the slug doesn't exist in the CMS, Webflow returns a 404 page. The proxy passes that through — you see the 404, your handler still runs (the URL still matches `/blog/[slug]`).

If you want different behavior for unknown slugs, check `document.title` or a known DOM marker inside your handler.

## Debugging the proxy

If pages don't load:

1. **Check `webflowStagingUrl`.** Open it in your browser directly — does the site load?
2. **Check the terminal log.** Look for `[viteflow] could not reach https://...`. Common causes:
   - Wrong staging URL (typo, wrong subdomain)
   - Network blocked (corporate firewall, VPN issue)
   - Webflow rate-limiting (rare)
3. **Check the browser network tab.** What status code did `localhost:5173/...` return? If 5xx, look at the response body for the upstream error.
4. **Curl the proxy directly:**

```sh
curl -i -H "Accept: text/html" http://localhost:5173/
```

Should return Webflow HTML with `data-viteflow` script tag injected.

## Mixed content (HTTPS staging vs HTTP localhost)

The dev server is HTTP. Your Webflow staging URL is HTTPS. When the browser loads `http://localhost:5173/` and the page references `https://cdn.prod.website-files.com/...` assets, it works fine — the proxy serves localhost HTTP, but resources can be HTTPS.

You will not run into mixed-content blocks in this direction. Mixed-content blocks only matter if you load the live HTTPS Webflow page and have it reference an HTTP localhost script — which **is not** the viteflow flow. Viteflow flips it: the localhost page is the "outer" page.

## Stopping the dev server

Ctrl+C in the terminal. If you started it with `nohup` or in the background, find the PID with `lsof -i :5173` and `kill PID`.
