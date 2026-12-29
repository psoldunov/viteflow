import type { Plugin } from 'vite';

const VIRTUAL_PREFIX = '\0viteflow:';

/**
 * Resolves GSAP imports to the globals Webflow loads on the page, in dev and in
 * the build.
 *
 * @remarks A missing global is logged, not thrown: every route shares one
 * bundle, so throwing here would stop the code of the whole site.
 * @returns The Vite plugin.
 */
export function pluginSiteGsap(): Plugin {
	return {
		name: 'viteflow:site-gsap',
		enforce: 'pre',
		config: () => ({ optimizeDeps: { exclude: ['gsap'] } }),
		resolveId(id) {
			if (id === 'gsap/all') {
				this.error(
					"[viteflow] 'gsap/all' does not work with siteGsap. Import each plugin from its own path, such as 'gsap/ScrollTrigger'.",
				);
			}
			return /^gsap(\/\w+)?$/.test(id) ? `${VIRTUAL_PREFIX}${id}` : null;
		},
		load(id) {
			if (!id.startsWith(VIRTUAL_PREFIX)) return null;
			const name = id.slice(id.search(/\w+$/));
			return `const value = window.${name};
if (!value) console.error('[viteflow] window.${name} is missing. Enable it under Site Settings → GSAP in Webflow and publish, or turn off siteGsap.');
export { value as ${name}, value as default };`;
		},
	};
}
