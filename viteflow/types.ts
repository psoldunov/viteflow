export type RouteContext = {
	/** Dynamic segments by name: `[slug].ts` on `/blog/hello` gives `{ slug: 'hello' }`. */
	params: Record<string, string>;
	/** Pathname without the locale prefix and without a trailing slash. */
	path: string;
	/** The matched entry of `locales` in viteflow.config.ts, or `null` on the primary locale. */
	locale: string | null;
};

export type RouteHandler = (ctx: RouteContext) => void | Promise<void>;

export type RouteModule = {
	default: RouteHandler;
};
