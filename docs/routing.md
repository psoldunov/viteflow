# Routing

Viteflow scans `/src/**/*.ts` and builds a route table. At runtime, the router matches `window.location.pathname` against the table and runs the matching handler.

## Filename rules

| File path | URL pathname |
|-----------|--------------|
| `src/_global.ts` | runs on every page (not a route, see below) |
| `src/index.ts` | `/` |
| `src/about.ts` | `/about` |
| `src/blog.ts` | `/blog` |
| `src/blog/index.ts` | `/blog` (same route as `src/blog.ts`) |
| `src/blog/[slug].ts` | `/blog/:slug` (any segment after `/blog/`) |
| `src/shop/cart.ts` | `/shop/cart` |
| `src/shop/[id].ts` | `/shop/:id` |
| `src/shop/[id]/edit.ts` | `/shop/:id/edit` |

Some files are never loaded as routes:

- Any file or folder whose name starts with `_` is private. It loads only when something imports it. `src/_global.ts` is the one exception.
- `*.d.ts` and `*.test.ts` files are ignored.

If two files produce the same route (`src/blog.ts` and `src/blog/index.ts`), the console shows an error. The first file in alphabetical path order is kept and the second is skipped.

### Conversion algorithm

1. Strip the `/src` prefix and the `.ts` suffix.
2. If the result ends in `/index`, strip `/index` (so `/blog/index` becomes `/blog`).
3. If the result is empty, treat it as `/`.
4. Replace each `[name]` segment with `:name` to mark it as a dynamic parameter.

## Static vs dynamic segments

Static segments are literal strings: `about`, `blog`, `shop`. They match exactly and case-sensitively.

Dynamic segments use `[name]` syntax in the filename and become `:name` in the route pattern. They match any non-empty path segment that does not contain `/`. The name can use any characters except `/` and `]`, so `[post-slug].ts` gives `params['post-slug']`.

```
src/blog/[slug].ts               → /blog/:slug
src/users/[id]/posts/[postId].ts → /users/:id/posts/:postId
```

The values are passed to your handler as `params`:

```ts
const handler: RouteHandler = ({ params }) => {
	console.log(params.slug);
	console.log(params.id);
	console.log(params.postId);
};
```

URL-encoded characters are decoded automatically. `slug=hello%20world` becomes `params.slug === 'hello world'`.

## Match precedence

When several routes match a path, viteflow compares them segment by segment from left to right. At the first segment that differs, a literal beats a dynamic one.

| URL | Winner | Also matches |
|-----|--------|--------------|
| `/users/me` | `/users/me` | `/users/:id` |
| `/shop/sale/featured` | `/shop/:category/:item` | `/:section/sale/featured` |

In the second row, `shop` is a literal where the other route has `:section`. That decides it, even though the other route has more literal segments.

## Path normalization

- Trailing slashes are ignored (except for `/`). `/about/` matches `src/about.ts`.
- Query strings and hashes are ignored. `/blog?utm=foo#section` matches `src/blog.ts`.
- Path matching is case-sensitive. `/About` does **not** match `src/about.ts`.

## Locales

List the subdirectory slugs of your site's secondary locales in `viteflow.config.ts`:

```ts
export default defineConfig({
	webflowStagingUrl: 'https://your-site.webflow.io',
	locales: ['es', 'fr'],
});
```

The router strips a leading locale segment before matching, so `src/about.ts` also runs on `/es/about`, and `/es` runs `src/index.ts`. The handler gets `path` without the locale, and `locale` set to `'es'`, or `null` on the primary locale.

The slug match is exact. Webflow lets you customize these slugs, so list them by hand. Translated page slugs are not mapped.

## The `_global` file

`src/_global.ts` is special. It is not a route: it runs on **every page** before the matched route handler.

Use it for:

- Global imports (CSS, libraries you want everywhere)
- Body-level event listeners
- Cookie banners, analytics, navigation behaviors
- Setting up global state that route handlers depend on

```ts
import type { RouteHandler } from '../viteflow/types.ts';
import './styles.css';
import 'gsap';

const handler: RouteHandler = ({ path }) => {
	console.log('page loaded:', path);
};

export default handler;
```

If the file does not exist, viteflow skips it silently.

## What is not supported

- **Catch-all routes.** No `[...rest].ts`. Route precisely or match a parent literal segment and inspect `window.location.pathname` yourself.
- **Optional segments.** `[[slug]]` does not work.
- **Nested layouts.** This is a router, not a UI framework. Webflow handles your layout.
- **Server-side anything.** All code runs in the browser.

## Adding a route while dev server runs

Just create the file. Creating or deleting a route file reloads the page, and the route table is up to date.

## Checking route output

The router logs to the browser console:

- `[viteflow:global] page loaded: /some/path` — global handler ran
- `[viteflow] no route matched for /some/path` — no handler matched (warning, dev only)
- `[viteflow] handler error in /src/blog.ts (/blog)` — your handler threw, error follows

Errors in a handler do **not** stop the global handler from running and do not prevent the page from rendering. They are logged and isolated.
