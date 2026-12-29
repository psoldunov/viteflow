import { defineConfig, loadEnv } from 'vite';
import cssInjectedByJsPlugin from 'vite-plugin-css-injected-by-js';
import { defineConfig as defineViteflowConfig } from './viteflow/config.ts';
import { pluginSiteGsap } from './viteflow/plugin-site-gsap.ts';
import { pluginWebflowProxy } from './viteflow/plugin-webflow-proxy.ts';
import baseConfig from './viteflow.config.ts';

export default defineConfig(({ command, mode }) => {
	// Shell env (process.env) wins over .env files; both win over viteflow.config.ts.
	const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env };
	const config = defineViteflowConfig({
		...baseConfig,
		webflowStagingUrl:
			env.WEBFLOW_STAGING_URL?.trim() || baseConfig.webflowStagingUrl,
		port: env.PORT ? Number(env.PORT) : baseConfig.port,
	});

	return {
		define: {
			'process.env.NODE_ENV': JSON.stringify(
				command === 'build' ? 'production' : 'development',
			),
			__VITEFLOW_LOCALES__: JSON.stringify(config.locales ?? []),
		},
		plugins: [
			pluginWebflowProxy(config.webflowStagingUrl),
			config.siteGsap && pluginSiteGsap(),
			cssInjectedByJsPlugin(),
		],
		appType: 'custom',
		server: {
			port: config.port,
			host: 'localhost',
			open: config.openOnDev !== false ? '/' : undefined,
		},
		build: {
			lib: {
				entry: 'viteflow/main.ts',
				formats: ['iife'],
				name: 'Viteflow',
				fileName: () => 'main.js',
			},
			sourcemap: true,
		},
	};
});
