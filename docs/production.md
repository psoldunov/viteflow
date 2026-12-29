# Production

How to take what you built locally and ship it to your Webflow site.

## Build

```sh
bun run build
```

This runs `vite build` and produces:

```
dist/
├── main.js          # minified IIFE bundle, single file, contains everything
└── main.js.map      # source map
```

Defaults:

- **Format**: IIFE (immediately-invoked function expression). Safe to drop into any HTML, no module loader needed.
- **Minified**: Yes (Oxc minifier).
- **Sourcemap**: Yes, separate file.
- **CSS**: Embedded — `vite-plugin-css-injected-by-js` inlines all your stylesheets and injects them as a `<style>` tag at runtime. No separate `.css` to ship.
- **Dependencies**: Bundled. Any library you import in `/src` (jQuery, GSAP, Swiper, etc.) becomes part of `main.js`.

A typical bundle is a few KB if you write vanilla DOM code, or 100–300 KB if you bring GSAP and similar libraries.

## Three deployment strategies

You have three choices for shipping `dist/main.js` to your Webflow site.

Whichever you pick, keep `data-viteflow-bundle` on the `<script>` tag: `bun dev` strips tags with that attribute, and without it the live and local bundles both run.

### Strategy A: Paste inline into Webflow Custom Code (simplest)

Best for: small bundles, zero infrastructure, easy rollback.

1. Run `bun run build`.
2. Open `dist/main.js` in your editor.
3. Copy the entire contents.
4. In Webflow, go to **Project Settings → Custom Code → Footer Code**.
5. Paste, wrapped in a `<script>` tag:

```html
<script data-viteflow-bundle>
/* paste contents of dist/main.js here */
</script>
```

6. Click **Save Changes** at the top.
7. **Publish** your site (Designer → top right → Publish).

Trade-offs:
- Fastest to ship, no extra hosting.
- Updates require a re-paste and re-publish.
- Webflow limits [custom code](https://help.webflow.com/hc/en-us/articles/33961357265299-Custom-code-in-head-and-body-tags) to 50,000 characters per field (site head, site footer, page head, page body, embeds).

If your bundle exceeds the limit, use Strategy B.

### Strategy B: Host on a CDN, reference by URL

Best for: bundles over a few KB, frequent updates, sites where you control deploys.

Pick any static host:

- **GitHub Pages** + a release tag
- **Cloudflare Pages**
- **Vercel** (`bunx vercel deploy`)
- **Netlify** (`netlify deploy --prod`)
- **AWS S3 + CloudFront**
- **jsDelivr** (auto-CDN for any GitHub release)

Upload `dist/main.js` to the host. Get a public URL like:

```
https://cdn.example.com/my-project/main.js
```

In Webflow Custom Code → Footer Code, reference it:

```html
<script src="https://cdn.example.com/my-project/main.js" data-viteflow-bundle defer></script>
```

Publish. Done.

To update: rebuild, upload the new `main.js` (overwrite or version it), and the next page load picks it up. Use cache-busting via query string or content-hashed filenames if you cache aggressively.

### Strategy C: Upload to Webflow + paste a generated tag (`bun run deploy`)

Best for: avoiding hand-built tarballs and remote hosts. Webflow handles hosting; you copy-paste the script tag once per release.

`bun run deploy` builds the bundle, uploads it to Webflow as a site asset, and prints a `<script>` tag pointing at the new asset URL. You paste that tag over the old one in Webflow's Footer Custom Code and publish.

Older `viteflow-bundle-*` assets are kept, because the live site uses the previous one until you publish the new tag. Once the new tag is live, you can delete old bundles by hand in the Assets panel.

**Why not fully automatic?** Webflow's Custom Code API accepts only OAuth tokens from a Data Client App; personal API tokens get `403 invalid_auth_version`.

**Setup:**

1. Create an API token in Webflow: **Site Settings → Apps & Integrations → API access → Generate API token**. Grant the `assets:write` scope.

2. Find your **Site ID** at **Site Settings → General → Site ID**.

3. Copy `.env.example` to `.env.local` and fill in:

   ```
   WEBFLOW_API_TOKEN=...
   WEBFLOW_SITE_ID=6123abc...
   ```

4. For an EU-hosted site, also set `WEBFLOW_API_URL=https://api.eu.webflow.com/v2`. The default is `https://api.webflow.com/v2`.

**Run:**

```sh
bun run deploy
```

You'll get output like:

```
[viteflow] uploading bundle as Webflow asset…
[viteflow] uploaded → https://cdn.prod.website-files.com/.../viteflow-bundle-1714583290000.js.txt

<script src="https://cdn.prod.website-files.com/.../viteflow-bundle-1714583290000.js.txt" data-viteflow-bundle defer></script>
```

Paste that line over the viteflow tag already in your Footer Custom Code, save, publish.

**How it works (and the one caveat):**

- The bundle is uploaded as `viteflow-bundle-<timestamp>.js.txt`. Webflow's Assets API doesn't accept raw `.js`, but it accepts `.txt`. Browsers run `<script src="...txt">` tags fine because classic scripts don't strictly enforce JS MIME — but if Webflow's CDN ever starts sending `X-Content-Type-Options: nosniff` with `text/plain` for assets, this would stop working. Today (2026), it works reliably.
- The asset filename includes a timestamp so each deploy gets a unique URL — no CDN cache invalidation gymnastics.
#### Cache-busting

If your CDN sets long `Cache-Control: max-age` headers, change the script URL each release:

```html
<script src="https://cdn.example.com/my-project/main.js?v=2026-04-27" data-viteflow-bundle defer></script>
```

Or have your CI rename files: `main.abc123.js`, and update the script tag automatically. (Beyond the scope of this template.)

## A note on `defer` vs `async`

The injected dev tag uses `type="module"`, which is implicitly deferred. For production:

- **`defer`** (recommended): script downloads in parallel, runs after HTML parsing completes. Predictable order, minimal blocking.
- **`async`**: script downloads in parallel, runs as soon as ready. Order is not guaranteed.
- **No attribute**: script blocks HTML parsing. Don't.

Webflow places its own scripts (`webflow.js`, jQuery if enabled) before `</body>`. Your script after them, with `defer`, gives you access to a fully parsed DOM and Webflow's runtime.

## Source maps in production

`bun run build` always emits `dist/main.js.map`. You have three choices:

1. **Ship it.** Browsers won't fetch it unless DevTools is open, so there's no overhead for end users. Useful for debugging production issues.
2. **Strip it.** Edit `vite.config.ts` and set `build.sourcemap: false`. Smaller `dist/`, no source visible to end users.
3. **Upload to error tracker.** If you use Sentry, BugSnag, or similar, upload the map there and strip from production. Errors get readable stack traces in your dashboard, but the source isn't exposed publicly.

## Continuous deployment

If your `/src` lives in git, automate `bun run build` on push:

### GitHub Actions example

```yaml
# .github/workflows/build.yml
name: Build viteflow bundle

on:
  push:
    branches: [main]

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: oven-sh/setup-bun@v2
      - run: bun install --frozen-lockfile
      - run: bun run build
      - run: bun run typecheck
      - run: bunx biome ci .
      - uses: actions/upload-artifact@v4
        with:
          name: main-bundle
          path: dist/
```

Add a deploy step that uploads `dist/main.js` to your CDN of choice.

## Rolling back

All three strategies support rollback:

- **Strategy A**: re-paste a previous version and re-publish. Webflow keeps a publish history under **Project Settings → Backups**.
- **Strategy B**: revert to a previous file on your CDN, or change the script tag URL back to a prior version.
- **Strategy C**: paste the previous tag again and publish. Its asset is still there unless you deleted it.

Always tag releases (`git tag v1.2.3`) so you can build any past version with `git checkout v1.2.3 && bun run build`.

## Verifying a deploy

After publishing, on the live site:

1. Open DevTools → Network tab.
2. Reload the page.
3. Confirm your script (`main.js`, or `viteflow-bundle-*.js.txt`) loads with status 200 and the expected file size.
4. Check Console for `[viteflow:global] page loaded: /...` messages. If you see them, your code is running.

If you don't see those logs but you do see your script in Network, check that the `<script>` tag is in the **published** HTML — view source on the live page.
