import { defineConfig } from './viteflow/config.ts';

export default defineConfig({
	/**
	 * Replace with your Webflow staging URL.
	 * Usually https://YOUR-SITE.webflow.io
	 */
	webflowStagingUrl: 'https://your-site.webflow.io',

	port: 5173,

	/** Open the proxied staging site in your browser on `bun dev`. */
	openOnDev: true,
});
