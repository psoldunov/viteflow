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

### Strategy C: Upload to Webflow (`bun run deploy`)

Best for: letting Webflow host the bundle.

`bun run deploy` builds the bundle and uploads it to Webflow as a site asset. Getting the script onto the site works in one of two ways:

| | Paste the tag | OAuth app |
|---|---|---|
| Setup | A site token | Your own Webflow app, once per Workspace |
| Each release | Paste the printed tag into Footer Code, publish | Nothing: deploy places the script and publishes |
| Token | `WEBFLOW_API_TOKEN` | `WEBFLOW_OAUTH_TOKEN`, from `bun run login` |

With `WEBFLOW_OAUTH_TOKEN` set, deploy uses the app; without it, deploy prints the tag. Webflow accepts only OAuth tokens on its Custom Code API, so a site token can't skip the paste.

Both ways need the **Site ID** from **Site Settings → General → Site ID** in `.env.local`, which you create by copying `.env.example`:

```
WEBFLOW_SITE_ID=6123abc...
```

For an EU-hosted site, also set `WEBFLOW_API_URL=https://api.eu.webflow.com/v2`.

#### Paste the tag

1. Create a token at **Site Settings → Apps & Integrations → API access → Generate API token**. Grant the `assets:write` scope.
2. Add it to `.env.local` as `WEBFLOW_API_TOKEN`.
3. Run `bun run deploy`. It prints the tag:

   ```
   [viteflow] uploading dist/main.js (3.0 KB)…

   Paste this over the old viteflow tag in Webflow → Site Settings → Custom Code →
   Footer Code, then save and publish:

   <script src="https://cdn.prod.website-files.com/.../viteflow-bundle-1714583290000.js.txt" data-viteflow-bundle defer></script>
   ```

4. Paste it into Footer Code, save, and publish.

#### OAuth app

Set up the app once:

1. As a Workspace admin, open **Workspace settings → Apps & Integrations → App Development** and create an app with the **Data Client** capability.
2. Set the redirect URI to exactly `http://localhost:8976/callback`.
3. Select the scopes `assets:write`, `sites:read`, `sites:write`, `custom_code:read` and `custom_code:write`.
4. Copy the client ID and secret into `.env.local`:

   ```
   WEBFLOW_CLIENT_ID=...
   WEBFLOW_CLIENT_SECRET=...
   ```

5. Run `bun run login`, open the link it prints, pick the site, and approve. The token is saved to `.env.local`.
6. Run `bun run deploy` once. The first deploy only reaches staging. If you pasted a viteflow tag into Footer Code before, delete it now, or the code runs twice.

After that:

```sh
bun run deploy                # publishes to the webflow.io staging site
bun run deploy --production   # publishes to staging and all custom domains
```

Publishing sends out everything that is staged in the Designer, including other people's unpublished changes. It works the other way round too: once a bundle is on staging, the next publish to your custom domains takes it live, even when someone starts it from the Designer.

An app that Webflow hasn't reviewed can only be installed in the Workspace that owns it. For a site in a client's Workspace, register the app there. Webflow allows one publish a minute, so wait before you follow a staging deploy with `--production`. Each deploy also registers a new version of the script, and Webflow caps a site at 800 registered scripts.

If Webflow refuses the script, deploy prints the tag, so the upload is still usable. Paste it only if the app has never placed the script on this site.

To go back to pasting, publish only at the end. The live site keeps its current bundle until then:

1. Take the app's script off the site, with the token from `.env.local`. This removes every script the app has placed there. For an EU-hosted site, use `api.eu.webflow.com`.

   ```sh
   curl -X DELETE -H "Authorization: Bearer <WEBFLOW_OAUTH_TOKEN>" https://api.webflow.com/v2/sites/<WEBFLOW_SITE_ID>/custom_code
   ```

2. Remove `WEBFLOW_OAUTH_TOKEN` from `.env.local` and set `WEBFLOW_API_TOKEN`.
3. Run `bun run deploy`, paste the tag into Footer Code, save, and publish.

#### How the upload works

- The bundle is uploaded as `viteflow-bundle-<timestamp>.js.txt`. Webflow's Assets API doesn't accept raw `.js`, but it accepts `.txt`. Browsers run `<script src="...txt">` tags because classic scripts don't enforce a JavaScript MIME type. If Webflow's CDN ever sends `X-Content-Type-Options: nosniff` with these files, this stops working.
- Each deploy gets a unique URL, so no CDN cache needs clearing.
- Older `viteflow-bundle-*` assets are kept, because the live site uses the previous one until you publish. Once the new bundle is live, you can delete old ones in the Assets panel.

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
- **Strategy C, pasted tag**: paste the previous tag again and publish. Its asset is still there unless you deleted it.
- **Strategy C, OAuth app**: check out the version you want and deploy it again.

Always tag releases (`git tag v1.2.3`) so you can build any past version with `git checkout v1.2.3 && bun run build`.

## Verifying a deploy

After publishing, on the live site:

1. Open DevTools → Network tab.
2. Reload the page.
3. Confirm your script (`main.js`, or `viteflow-bundle-*.js.txt`) loads with status 200 and the expected file size.
4. Check Console for `[viteflow:global] page loaded: /...` messages. If you see them, your code is running.

If you don't see those logs but you do see your script in Network, check that the `<script>` tag is in the **published** HTML — view source on the live page.
