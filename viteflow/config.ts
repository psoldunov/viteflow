export type ViteflowConfig = {
	/**
	 * URL of your Webflow staging site (e.g. "https://my-site.webflow.io").
	 * The dev server proxies this site and injects your local code, so you don't
	 * need to edit Webflow Custom Code during development. Any path is ignored.
	 */
	webflowStagingUrl: string;

	/**
	 * Local dev server port. Default 5173.
	 */
	port?: number;

	/**
	 * Auto-open browser at http://localhost:PORT/ on `bun dev`. Default true.
	 */
	openOnDev?: boolean;

	/**
	 * Subdirectory slugs of your secondary locales, e.g. ["es", "fr"]. With them
	 * set, src/about.ts also runs on /es/about and handlers receive `locale`.
	 */
	locales?: string[];

	/**
	 * Resolve `import … from 'gsap'` and `'gsap/PluginName'` to the GSAP that
	 * Webflow loads on the page instead of bundling a second copy. Requires GSAP,
	 * and each plugin you import, to be enabled in the site's settings. Default
	 * false.
	 */
	siteGsap?: boolean;
};

/**
 * Checks a viteflow config. Used for viteflow.config.ts, and again by
 * vite.config.ts once environment overrides are applied.
 *
 * @param config - The config to check.
 * @returns The same config.
 * @throws Error naming the first invalid option.
 */
export function defineConfig(config: ViteflowConfig): ViteflowConfig {
	const { webflowStagingUrl, port, openOnDev, locales, siteGsap } = config;

	const protocol = URL.parse(webflowStagingUrl)?.protocol;
	if (protocol !== 'https:' && protocol !== 'http:') {
		throw new Error(
			`[viteflow] webflowStagingUrl must be a full URL such as "https://example.webflow.io". Got "${webflowStagingUrl}".`,
		);
	}
	if (
		port !== undefined &&
		(!Number.isInteger(port) || port < 1 || port > 65535)
	) {
		throw new Error(
			`[viteflow] port must be an integer between 1 and 65535. Got ${port}.`,
		);
	}
	if (openOnDev !== undefined && typeof openOnDev !== 'boolean') {
		throw new Error('[viteflow] openOnDev must be a boolean.');
	}
	if (siteGsap !== undefined && typeof siteGsap !== 'boolean') {
		throw new Error('[viteflow] siteGsap must be a boolean.');
	}
	if (
		locales !== undefined &&
		!(
			Array.isArray(locales) &&
			locales.every((locale) => /^[^/\s]+$/.test(locale))
		)
	) {
		throw new Error(
			'[viteflow] locales must be an array of subdirectory slugs without slashes, such as ["es", "fr"].',
		);
	}
	return config;
}
