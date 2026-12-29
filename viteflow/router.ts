import type { RouteContext, RouteHandler, RouteModule } from './types.ts';

type Route = {
	filePath: string;
	segments: string[];
	regex: RegExp;
	paramNames: string[];
	handler: RouteHandler;
};

type RouterOptions = {
	/** Handler of `src/_global.ts`, run before the route on every page. */
	globalHandler?: RouteHandler;
	/** Route modules by file path, as `import.meta.glob` returns them. */
	modules: Record<string, RouteModule>;
	/** Subdirectory slugs of the site's secondary locales. */
	locales: readonly string[];
};

/**
 * Turns a route file path into URL segments.
 *
 * @param filePath - Path such as `/src/blog/[slug].ts`.
 * @returns The segments, with `[name]` kept as `:name` and a final `index` dropped.
 */
function toSegments(filePath: string): string[] {
	return filePath
		.replace(/^\/src\//, '')
		.replace(/\.ts$/, '')
		.replace(/(^|\/)index$/, '')
		.split('/')
		.filter(Boolean)
		.map((segment) => segment.replace(/^\[([^\]]+)\]$/, ':$1'));
}

/**
 * Builds the regex that matches a route's pathname.
 *
 * @param segments - Segments from `toSegments`.
 * @returns A regex with one capture group per dynamic segment.
 */
function toRegex(segments: readonly string[]): RegExp {
	const parts = segments.map((segment) =>
		segment.startsWith(':')
			? '([^/]+)'
			: segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
	);
	return new RegExp(`^/${parts.join('/')}$`);
}

/**
 * Orders routes left to right: at the first segment that differs, a literal
 * comes before a dynamic one.
 *
 * @param a - First route.
 * @param b - Second route.
 * @returns A sort comparator result.
 */
function compareRoutes(a: Route, b: Route): number {
	const length = Math.min(a.segments.length, b.segments.length);
	for (let i = 0; i < length; i++) {
		const aSegment = a.segments[i] ?? '';
		const bSegment = b.segments[i] ?? '';
		const aDynamic = aSegment.startsWith(':');
		const bDynamic = bSegment.startsWith(':');
		if (aDynamic !== bDynamic) return aDynamic ? 1 : -1;
	}
	return 0;
}

/**
 * Builds the route table.
 *
 * @remarks A file that can't be used is reported and skipped: this runs in the
 * visitor's browser, where throwing would stop every handler on the site.
 * @param modules - Route modules by file path.
 * @returns The routes, most specific first.
 */
function buildRoutes(modules: Record<string, RouteModule>): Route[] {
	const byRegex = new Map<string, Route>();
	for (const [filePath, module] of Object.entries(modules)) {
		const segments = toSegments(filePath);
		const regex = toRegex(segments);
		const existing = byRegex.get(regex.source);
		if (existing) {
			console.error(
				`[viteflow] ${filePath} skipped: ${existing.filePath} already handles the same URLs`,
			);
			continue;
		}
		if (typeof module.default !== 'function') {
			console.error(`[viteflow] ${filePath} skipped: no default export`);
			continue;
		}
		byRegex.set(regex.source, {
			filePath,
			segments,
			regex,
			paramNames: segments
				.filter((segment) => segment.startsWith(':'))
				.map((segment) => segment.slice(1)),
			handler: module.default,
		});
	}
	return [...byRegex.values()].sort(compareRoutes);
}

/**
 * Splits a pathname into its locale and the path the routes match on.
 *
 * @param pathname - `location.pathname`.
 * @param locales - Known locale slugs.
 * @returns The locale, or `null`, and the path without locale or trailing slash.
 */
function splitLocale(
	pathname: string,
	locales: readonly string[],
): { locale: string | null; path: string } {
	const trimmed = pathname.replace(/\/$/, '') || '/';
	const first = trimmed.split('/')[1] ?? '';
	if (!locales.includes(first)) return { locale: null, path: trimmed };
	return { locale: first, path: trimmed.slice(first.length + 1) || '/' };
}

/**
 * Percent-decodes a URL segment.
 *
 * @param raw - The segment as it appears in the URL.
 * @returns The decoded segment, or `raw` when it is malformed.
 */
function decode(raw: string): string {
	try {
		return decodeURIComponent(raw);
	} catch {
		return raw;
	}
}

/**
 * Runs a handler and logs what it throws, so one handler can't stop the next.
 *
 * @param label - Name for the log line.
 * @param handler - The handler to run.
 * @param ctx - Context passed to it.
 */
async function runHandler(
	label: string,
	handler: RouteHandler,
	ctx: RouteContext,
): Promise<void> {
	try {
		await handler(ctx);
	} catch (err) {
		console.error(`[viteflow] handler error in ${label}`, err);
	}
}

/**
 * Creates the function that runs the handlers for a page.
 *
 * @param options - The global handler, the route modules and the locales.
 * @returns A function that takes `location.pathname` and resolves once the
 * global handler and the matching route handler are done.
 */
export function createDispatch({
	globalHandler,
	modules,
	locales,
}: RouterOptions): (pathname: string) => Promise<void> {
	const routes = buildRoutes(modules);

	return async (pathname) => {
		const { locale, path } = splitLocale(pathname, locales);
		if (globalHandler) {
			await runHandler('_global.ts', globalHandler, {
				params: {},
				path,
				locale,
			});
		}

		for (const route of routes) {
			const match = route.regex.exec(path);
			if (!match) continue;
			const params = Object.fromEntries(
				route.paramNames.map((name, i) => [name, decode(match[i + 1] ?? '')]),
			);
			await runHandler(route.filePath, route.handler, { params, path, locale });
			return;
		}

		if (import.meta.env.DEV) {
			console.warn('[viteflow] no route matched for', path);
		}
	};
}
