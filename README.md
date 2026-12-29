# viteflow

Lean Webflow custom-code dev server with live reload + source maps. Bun + Vite + TypeScript. Next.js-style file-based routing.

The dev server **proxies your Webflow staging site** through localhost and **auto-injects the localhost script tag** — no need to edit Webflow Custom Code while developing.

## Documentation

Full guides live in [`/docs`](./docs/README.md):

- [Getting Started](./docs/getting-started.md) — install and run your first dev session
- [Configuration](./docs/configuration.md) — `viteflow.config.ts` reference
- [Routing](./docs/routing.md) — file-based routing rules
- [Handlers](./docs/handlers.md) — handler signature, lifecycle, idempotency
- [Styles](./docs/styles.md) — CSS, Sass
- [Development](./docs/development.md) — proxy mechanics, reloads, debugging
- [Production](./docs/production.md) — building and deploying
- [Recipes](./docs/recipes.md) — GSAP, jQuery, forms, lazy loading, more
- [Troubleshooting](./docs/troubleshooting.md) — common errors and fixes
- [Scripts](./docs/scripts.md) — every `package.json` command

## Quickstart

You need [Bun](https://bun.sh) and [Node.js](https://nodejs.org) 22.12 or newer. Vite runs on Node.

```sh
bun create psoldunov/viteflow my-project
cd my-project
bun install
```

Edit `viteflow.config.ts`:

```ts
export default defineConfig({
	webflowStagingUrl: 'https://your-site.webflow.io',
});
```

Run dev:

```sh
bun dev
```

Browser opens `http://localhost:5173/` showing your Webflow staging site with localhost JS injected. TypeScript edits in `/src` reload the page; CSS edits apply in place. Source maps point at original `.ts` files.

## Routing snapshot

| File | URL |
|------|-----|
| `src/_global.ts` | every page (runs first) |
| `src/index.ts` | `/` |
| `src/about.ts` | `/about` |
| `src/blog.ts` | `/blog` |
| `src/blog/[slug].ts` | `/blog/:slug` |
| `src/_lib/*` | not routes — private utility files (underscore prefix) |

See [Routing](./docs/routing.md) for the full rules.

## Handler shape

```ts
import type { RouteHandler } from '../viteflow/types.ts';

const handler: RouteHandler = ({ params, path }) => {
	// your DOM code, GSAP animations, event listeners, etc.
};

export default handler;
```

See [Handlers](./docs/handlers.md) for context object, async, error handling, and idempotency patterns.

## Build

```sh
bun run build
```

Single file `dist/main.js` (minified IIFE with embedded CSS) + `dist/main.js.map`. Paste into Webflow Custom Code or host on a CDN. See [Production](./docs/production.md).

## Deploy

Three ways to ship the bundle to your Webflow site:

- **Paste inline** — copy `dist/main.js` into Project Settings → Custom Code → Footer Code, inside `<script data-viteflow-bundle>`. Simplest, but limited to 50,000 characters.
- **Host on a CDN** — upload `dist/main.js` anywhere (GitHub Pages, Cloudflare, Vercel, jsDelivr…) and reference it from Footer Code with `<script src="…" data-viteflow-bundle defer></script>`.
- **`bun run deploy`** — builds and uploads the bundle to Webflow as a site asset. With a site token it prints a `<script>` tag for you to paste into Footer Code. With your own Webflow app (`bun run login`) it places the script and publishes to staging, or to your domains with `--production`.

Keep the `data-viteflow-bundle` attribute on the tag: `bun dev` strips tags that have it, and without it the live and local bundles both run.

See [Production](./docs/production.md) for the full walkthrough, cache-busting, rollback, and CI examples.

## Layout

```
viteflow/                      # framework internals (don't edit)
  main.ts                      # bundle entry
  router.ts                    # match + dispatch
  types.ts                     # RouteHandler, RouteContext
  config.ts                    # ViteflowConfig + defineConfig
  webflow.ts                   # onWebflowReady + Webflow globals
  plugin-webflow-proxy.ts      # Vite plugin: proxy + script injection
src/                           # your code
  _global.ts                   # runs everywhere
  styles.css                   # bundled into dist/main.js
  index.ts                     # /
  about.ts                     # /about
  blog.ts                      # /blog
  blog/[slug].ts               # /blog/:slug
  _lib/                        # private utilities (underscore = ignored by router)
viteflow.config.ts             # your staging URL + dev options
vite.config.ts                 # Vite config (proxy + CSS inlining)
biome.json                     # linter + formatter
tsconfig.json                  # strict TS
package.json
docs/                          # full documentation
```

## Coding agents

Webflow's docs index is <https://developers.webflow.com/llms.txt>, and any docs URL returns markdown with `.md` appended. The Webflow site MCP server is <https://mcp.webflow.com/mcp>.

## License

[MIT](./LICENSE)
