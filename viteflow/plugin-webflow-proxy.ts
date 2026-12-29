import type { IncomingMessage, ServerResponse } from 'node:http';
import { buffer } from 'node:stream/consumers';
import type { HtmlTagDescriptor, Plugin, ViteDevServer } from 'vite';
import { VITEFLOW_BUNDLE_TAG_REGEX } from './marker.ts';

/**
 * Where Webflow's password page posts its form. Webflow does not document
 * this endpoint; it is the `action` of the form on that page.
 */
const PASSWORD_FORM_PATH = '/.wf_auth';

const ALLOWED_RESPONSE_HEADERS = new Set([
	'content-type',
	'cache-control',
	'etag',
	'last-modified',
	'expires',
	'vary',
	'content-disposition',
	'accept-ranges',
]);

const VITEFLOW_TAG: HtmlTagDescriptor = {
	tag: 'script',
	attrs: {
		type: 'module',
		src: '/viteflow/main.ts',
		'data-viteflow': '',
	},
	injectTo: 'body',
};

/**
 * Resolves a dev server request to its URL on the staging site.
 *
 * @param origin - Origin of the staging site.
 * @param reqUrl - The request's path and query.
 * @returns The target, or `null` when it is not on the staging site.
 */
function toUpstreamUrl(origin: string, reqUrl: string): URL | null {
	const target = URL.parse(reqUrl, origin);
	return target?.origin === origin ? target : null;
}

/**
 * Rewrites a redirect so that one within the staging site stays on localhost.
 *
 * @param location - The upstream `Location` header.
 * @param from - The URL that answered with the redirect.
 * @returns A path for a redirect within the site, else the absolute URL.
 */
function toLocalLocation(location: string, from: URL): string {
	const to = new URL(location, from);
	return to.origin === from.origin
		? `${to.pathname}${to.search}${to.hash}`
		: to.href;
}

/**
 * Fetches a request from the staging site without following redirects.
 *
 * @param req - The browser's request; its body is sent only for a POST.
 * @param target - The URL to fetch.
 * @param cookies - Cookies the staging site set, by name.
 * @returns The staging site's response.
 */
async function fetchUpstream(
	req: IncomingMessage,
	target: URL,
	cookies: ReadonlyMap<string, string>,
): Promise<Response> {
	return fetch(target, {
		method: req.method,
		redirect: 'manual',
		headers: {
			'User-Agent': 'viteflow-dev',
			accept: req.headers.accept ?? '*/*',
			...(req.headers['content-type'] && {
				'content-type': req.headers['content-type'],
			}),
			...(cookies.size > 0 && {
				cookie: [...cookies]
					.map(([name, value]) => `${name}=${value}`)
					.join('; '),
			}),
		},
		body: req.method === 'POST' ? await buffer(req) : undefined,
	});
}

/**
 * Reads the cookies a response sets.
 *
 * @param upstream - The staging site's response.
 * @returns Name and value of each cookie, attributes dropped.
 */
function readSetCookies(upstream: Response): [string, string][] {
	return upstream.headers.getSetCookie().map((header) => {
		const [pair = ''] = header.split(';');
		const separator = pair.indexOf('=');
		return [pair.slice(0, separator).trim(), pair.slice(separator + 1).trim()];
	});
}

/**
 * Sends a staging response to the browser. HTML goes through Vite, which adds
 * the dev scripts; everything else is passed on unchanged.
 *
 * @param server - The dev server.
 * @param reqUrl - The request's path and query.
 * @param target - The URL the response came from.
 * @param upstream - The staging site's response.
 * @param res - The response to write.
 */
async function sendUpstream(
	server: ViteDevServer,
	reqUrl: string,
	target: URL,
	upstream: Response,
	res: ServerResponse,
): Promise<void> {
	res.statusCode = upstream.status;
	const location = upstream.headers.get('location');
	if (location) res.setHeader('Location', toLocalLocation(location, target));

	if (upstream.headers.get('content-type')?.includes('text/html')) {
		const html = await upstream.text();
		res.setHeader('Content-Type', 'text/html; charset=utf-8');
		res.end(await server.transformIndexHtml(reqUrl, html));
		return;
	}

	upstream.headers.forEach((value, key) => {
		if (ALLOWED_RESPONSE_HEADERS.has(key.toLowerCase())) {
			res.setHeader(key, value);
		}
	});
	res.end(Buffer.from(await upstream.arrayBuffer()));
}

/**
 * Serves the staging site through the dev server with the local code injected.
 *
 * @remarks The cookie that unlocks a password-protected site is kept in memory
 * here and never reaches the browser, and the browser's own cookies are never
 * sent upstream: cookies on localhost are shared by every local app.
 * @param stagingUrl - A valid URL on the staging site. Only its origin is used.
 * @returns The Vite plugin.
 */
export function pluginWebflowProxy(stagingUrl: string): Plugin {
	const { origin } = new URL(stagingUrl);
	const cookies = new Map<string, string>();

	return {
		name: 'viteflow:webflow-proxy',
		transformIndexHtml(html) {
			return {
				html: html.replace(VITEFLOW_BUNDLE_TAG_REGEX, ''),
				tags: [VITEFLOW_TAG],
			};
		},
		configureServer(server) {
			return () => {
				server.middlewares.use(async (req, res, next) => {
					const url = req.url ?? '/';
					const target = toUpstreamUrl(origin, url);
					if (!target) return next();

					const isPasswordForm =
						req.method === 'POST' && target.pathname === PASSWORD_FORM_PATH;
					if (
						req.method !== 'GET' &&
						req.method !== 'HEAD' &&
						!isPasswordForm
					) {
						return next();
					}

					let upstream: Response;
					try {
						upstream = await fetchUpstream(req, target, cookies);
					} catch (err) {
						const { message, cause } = err as Error;
						const reason = `[viteflow] could not reach ${target.href}: ${message}${cause ? ` (${cause})` : ''}`;
						server.config.logger.error(reason);
						res.statusCode = 502;
						res.setHeader('Content-Type', 'text/plain; charset=utf-8');
						res.end(reason);
						return;
					}

					if (isPasswordForm) {
						for (const [name, value] of readSetCookies(upstream)) {
							cookies.set(name, value);
						}
					}

					try {
						await sendUpstream(server, url, target, upstream, res);
					} catch (err) {
						next(err);
					}
				});
			};
		},
	};
}
