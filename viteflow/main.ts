import { createDispatch } from './router.ts';
import type { RouteModule } from './types.ts';

const globalModules = import.meta.glob<RouteModule>('/src/_global.ts', {
	eager: true,
});

const modules = import.meta.glob<RouteModule>(
	[
		'/src/**/*.ts',
		'!/src/**/_*',
		'!/src/**/_*/**',
		'!/src/**/*.d.ts',
		'!/src/**/*.test.ts',
	],
	{ eager: true },
);

const dispatch = createDispatch({
	globalHandler: globalModules['/src/_global.ts']?.default,
	modules,
	locales: __VITEFLOW_LOCALES__,
});

void dispatch(window.location.pathname);
