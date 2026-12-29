# Configuration

The single source of project-level configuration is `viteflow.config.ts` at the project root.

## File location

```
your-project/
├── viteflow.config.ts    ← edit this
├── viteflow/             ← framework internals (do not edit)
└── src/                  ← your code
```

## The `defineConfig` helper

```ts
import { defineConfig } from './viteflow/config.ts';

export default defineConfig({
	webflowStagingUrl: 'https://your-site.webflow.io',
	port: 5173,
	openOnDev: true,
});
```

`defineConfig` returns the config unchanged. It gives your editor autocomplete and inline documentation, and stops with a clear error when a value is invalid. `vite.config.ts` runs the same check again after applying env overrides, so you could equally well do:

```ts
import type { ViteflowConfig } from './viteflow/config.ts';

const config: ViteflowConfig = { webflowStagingUrl: '...' };
export default config;
```

But `defineConfig` is shorter.

## Options reference

### `webflowStagingUrl` (required, `string`)

The full URL of your Webflow site. The dev server fetches HTML from this URL and rewrites it to inject your custom code.

```ts
webflowStagingUrl: 'https://your-site.webflow.io';
```

Acceptable formats:

- `https://your-site.webflow.io` (default Webflow staging)
- `https://your-site.webflow.io/` (trailing slash is fine)
- `https://staging.example.com` (custom Webflow-hosted staging domain)

The protocol must be `https://` or `http://`. Only the origin is used; any path is ignored.

To work against a [page branch](https://help.webflow.com/hc/en-us/articles/33961355506195-Page-branching), set `WEBFLOW_STAGING_URL` to the branch's staging URL. This should work, since the proxy treats it like any other origin.

### `port` (optional, `number`, default `5173`)

The local port the dev server listens on.

```ts
port: 3000;
```

If the port is taken, Vite auto-increments. So if `5173` is busy, you get `5174` and a log line about it.

### `locales` (optional, `string[]`)

The subdirectory slugs of your site's secondary locales. See [Routing → Locales](./routing.md#locales).

```ts
locales: ['es', 'fr'];
```

### `siteGsap` (optional, `boolean`, default `false`)

When `true`, `import { gsap } from 'gsap'` and `import { ScrollTrigger } from 'gsap/ScrollTrigger'` use the copy that Webflow loads when GSAP is switched on in the site settings, in dev and in the build. The bundle then has no second copy. Two copies on one page would have separate ScrollTrigger registries.

```ts
siteGsap: true;
```

- Install the package for its types only: `bun add -d gsap`.
- If GSAP or a plugin is not enabled on the site, the console names the missing global.
- `gsap/all` is not supported with this option. Import each plugin from its own path.

When `false`, the npm copy is bundled.

### `openOnDev` (optional, `boolean`, default `true`)

When `true`, `bun dev` opens your default browser at `http://localhost:PORT/` after the server boots.

Set to `false` if you prefer to open the browser manually, or if you are running in CI / a remote dev container.

```ts
openOnDev: false;
```

## Vite config

The standard Vite config lives at `vite.config.ts`. It reads `viteflow.config.ts` and wires up:

- The Webflow proxy plugin
- The CSS-in-JS injector plugin
- The dev server port and auto-open behavior
- The production build (single-file IIFE with sourcemap and embedded CSS)

You can edit `vite.config.ts` if you need to add Vite plugins (PostCSS, Sass loader, etc.). See [Styles](./styles.md) for examples.

## TypeScript config

`tsconfig.json` ships with strict defaults:

- `target: ES2022`
- `module: ESNext`
- `moduleResolution: bundler`
- `strict: true`
- `noUnusedLocals: true`
- `noUnusedParameters: true`
- `isolatedModules: true`
- DOM and Node typings included

Run a one-off type check:

```sh
bun run typecheck
```

## Linter / formatter (Biome)

Biome handles both formatting and linting. Configuration is in `biome.json`. Defaults:

- Tab indentation
- Single quotes for JS/TS
- Recommended lint rules
- Auto-organize imports on save

Run:

```sh
bun run lint     # lint only
bun run format   # format only
bun run check    # lint + format with auto-fix
```

To customize rules, edit `biome.json`. See [Biome's docs](https://biomejs.dev/reference/configuration/) for the full schema.

## Environment variables

Two purposes:

1. **Configure viteflow itself.** `.env.local` is the recommended primary source — `viteflow.config.ts` is a fallback for committed defaults (useful when shipping a template). Env values always win.
2. **Inject build-time constants into client code** via Vite's standard `import.meta.env`.

### Configure via `.env.local`

Create `.env.local` at the project root (gitignored). Set whichever of these you need:

```
# Dev server:
WEBFLOW_STAGING_URL=https://my-other-staging.webflow.io
PORT=4000

# Deploy (`bun run deploy`):
WEBFLOW_SITE_ID=6123abc...
# Either a site token, to paste the script tag yourself:
WEBFLOW_API_TOKEN=...
# or your own Webflow app; `bun run login` then adds WEBFLOW_OAUTH_TOKEN:
WEBFLOW_CLIENT_ID=...
WEBFLOW_CLIENT_SECRET=...
# EU-hosted sites only (default: https://api.webflow.com/v2)
WEBFLOW_API_URL=https://api.eu.webflow.com/v2
```

Precedence is always **env > config file**. `WEBFLOW_STAGING_URL` and `PORT` are validated like the config file: a URL without `https://` (or `http://`) or a bad port stops startup with an error. Pairings:

| Setting | Env var | `viteflow.config.ts` field |
|---|---|---|
| Webflow staging URL | `WEBFLOW_STAGING_URL` | `webflowStagingUrl` |
| Dev server port | `PORT` | `port` |
| Webflow Site ID (for deploy) | `WEBFLOW_SITE_ID` | *(env-only)* |
| Webflow site token | `WEBFLOW_API_TOKEN` | *(env-only)* |
| Webflow app credentials (for `bun run login`) | `WEBFLOW_CLIENT_ID`, `WEBFLOW_CLIENT_SECRET` | *(env-only)* |
| Webflow OAuth token (wins over the site token) | `WEBFLOW_OAUTH_TOKEN` | *(env-only)* |
| Webflow API base URL (for deploy) | `WEBFLOW_API_URL` | *(env-only)* |

`openOnDev`, `locales` and `siteGsap` are config-only.

Only the deploy and login scripts use the tokens and app credentials. Your `/src` code can't read them, so they can't end up in `dist/main.js`.

Supported env files (Vite convention, picked up automatically):

| File | Loaded for | Tracked in git? |
|------|-----------|-----------------|
| `.env` | All modes | **No** (gitignored) |
| `.env.local` | All modes | **No** (gitignored) |
| `.env.development` | `bun dev` | Yes |
| `.env.development.local` | `bun dev` | **No** |
| `.env.production` | `bun run build` | Yes |
| `.env.production.local` | `bun run build` | **No** |
| `.env.example` | Reference template | Yes |

`.env.example` ships with the template documenting all supported variables. Copy it to `.env.local` to use:

```sh
cp .env.example .env.local
```

### Client-side variables

To expose a variable to your `/src` code, prefix with `VITE_`:

```
VITE_API_URL=https://api.example.com
```

```ts
// in any /src file
const apiUrl = import.meta.env.VITE_API_URL;
```

These are inlined at build time — they end up in `dist/main.js` as plain string literals. **Never put secrets in `VITE_*` variables** — anyone with the bundle can read them.

For secrets used by your handlers (API tokens, etc.), accept that they are visible in the bundle and treat them as public. If you need true secrets, your handlers should call your own backend, which holds the secrets server-side.
