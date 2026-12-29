# Styles

Viteflow ships with full CSS support: import styles from any TypeScript file, see edits apply in place in dev, and end up with a single self-contained `dist/main.js` in production.

## Plain CSS

Create a `.css` file under `/src` and import it from a TypeScript file:

```css
/* src/styles.css */
:root {
	--accent: #ff5722;
}

.cta-button {
	background: var(--accent);
	color: white;
	transition: transform 200ms ease;
}

.cta-button:hover {
	transform: translateY(-2px);
}
```

```ts
// src/_global.ts
import './styles.css';
```

The CSS now applies on every page (because `_global.ts` runs everywhere).

## Per-route CSS

Importing CSS from `src/checkout.ts` does **not** scope it to `/checkout`. All route files are in one bundle, so their CSS loads on every page.

Scope with a selector instead. For example, add a `data-page="checkout"` attribute to the page's body or wrapper in Webflow:

```css
/* src/_styles/checkout.css */
[data-page='checkout'] .cta-button {
	width: 100%;
}
```

The `_styles/` folder starts with an underscore, so it is not scanned for routes. See [Handlers → Importing shared utilities](./handlers.md#importing-shared-utilities).

## How it works

### Dev

Vite handles CSS natively. When you import `./styles.css` from `_global.ts`, the dev server:

1. Transforms the import into a JS module that injects a `<style>` tag.
2. Applies saved CSS changes in place, without reloading the page.

### Production

The Vite plugin [`vite-plugin-css-injected-by-js`](https://github.com/marco-prontera/vite-plugin-css-injected-by-js) (configured in `vite.config.ts`) takes the extracted CSS and inlines it into a runtime `<style>` injection inside `dist/main.js`.

Result: **one file**, no separate `.css` for you to host or paste. When the bundle runs in the browser, it appends a `<style>` tag to `<head>` containing all your CSS, before any handler runs, as in dev.

## Sass

Vite supports Sass out of the box if you install the preprocessor:

```sh
bun add -d sass
```

Now you can import `.scss` files:

```scss
// src/styles.scss
$accent: #ff5722;

.cta-button {
	background: $accent;
}
```

```ts
import './styles.scss';
```

No additional Vite config needed.

## PostCSS

Vite also auto-detects PostCSS. Add a `postcss.config.js` at the project root and Vite picks it up:

```js
// postcss.config.js
export default {
	plugins: {
		autoprefixer: {},
		'postcss-preset-env': { stage: 2 },
	},
};
```

Install whichever PostCSS plugins you need:

```sh
bun add -d autoprefixer postcss-preset-env
```

## CSS modules

Files matching `*.module.css` are treated as CSS modules:

```css
/* src/_components/card.module.css */
.card {
	border: 1px solid #ddd;
	padding: 1rem;
}
```

```ts
import styles from '../_components/card.module.css';

document.querySelector('.product')?.classList.add(styles.card);
```

Class names are hashed at build time so they cannot collide with Webflow's classes.

## Targeting Webflow elements

Webflow exposes useful selectors you can rely on:

- Class selectors set in the Designer: `.your-class-name`
- Element IDs: `#your-element`
- Webflow-generated classes: `.w-button`, `.w-form`, etc. (avoid relying on these — they may change)
- CMS bindings: `[data-w-cms]`
- The `data-wf-page` attribute on `<html>`, useful for page-level scoping

For maintainability, prefer adding stable class names in the Designer and targeting those.

## Loading order

1. Webflow's own CSS loads first (from the staging or production HTML).
2. Your bundle runs and injects its `<style>` tag, which lands in `<head>` after Webflow's stylesheets — so your styles win on specificity ties.

If you need to override Webflow with the same selector, use either higher specificity (`html .your-class`) or `!important`.

## CSS-in-JS / Tailwind

Viteflow does not include Tailwind. To add Tailwind v4:

1. `bun add -d tailwindcss @tailwindcss/vite`
2. Add the plugin to `vite.config.ts`:

```ts
import tailwindcss from '@tailwindcss/vite';

// in the existing plugins array:
plugins: [tailwindcss() /* , ...the others */],
```

3. Add the import to `src/styles.css`:

```css
@import "tailwindcss";
```

There is no init command and no config file. The output is bundled into `dist/main.js`.

That import includes Tailwind's preflight reset, which would restyle your Webflow page. To leave Webflow's base styles alone, import only the theme and utilities instead:

```css
@layer theme, utilities;
@import "tailwindcss/theme.css" layer(theme);
@import "tailwindcss/utilities.css" layer(utilities);
```
