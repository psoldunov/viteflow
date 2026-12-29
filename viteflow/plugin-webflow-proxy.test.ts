import assert from 'node:assert/strict';
import { createServer as createHttpServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { createServer, type ViteDevServer } from 'vite';
import { pluginWebflowProxy } from './plugin-webflow-proxy.ts';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0xff, 0x00, 0xfe]);
const BROWSER_ACCEPT = 'text/html,application/xhtml+xml,*/*;q=0.8';

let site: Server;
let siteUrl: string;
let vite: ViteDevServer;
let dev: Server;
let devUrl: string;

/**
 * Starts a server on a free local port.
 *
 * @param server - The server to start.
 * @returns Its origin.
 */
async function listen(server: Server): Promise<string> {
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

/**
 * Requests a page from the dev server the way a browser navigates to it.
 *
 * @param path - Path on the dev server.
 * @param init - Extra fetch options.
 * @returns The response, with redirects not followed.
 */
function browse(path: string, init: RequestInit = {}): Promise<Response> {
	return fetch(`${devUrl}${path}`, {
		redirect: 'manual',
		...init,
		headers: { accept: BROWSER_ACCEPT, ...init.headers },
	});
}

/**
 * Stands in for a published Webflow site, with `/secret` behind a password.
 *
 * @returns The server, not yet listening.
 */
function createFakeSite(): Server {
	return createHttpServer((req, res) => {
		const html = (status: number, body: string) => {
			res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' });
			res.end(`<!doctype html><html><head></head><body>${body}</body></html>`);
		};
		if (req.method === 'POST' && req.url === '/.wf_auth') {
			let form = '';
			req.on('data', (chunk) => {
				form += chunk;
			});
			req.on('end', () => {
				const ok = new URLSearchParams(form).get('pass') === 'open sesame';
				res.writeHead(302, {
					location: `${siteUrl}/secret`,
					...(ok
						? { 'set-cookie': 'wf_auth=token; Path=/; Secure; HttpOnly' }
						: {}),
				});
				res.end();
			});
			return;
		}
		switch (req.url) {
			case '/':
				return html(
					200,
					'<h1>Home</h1><script defer src="https://cdn.example/b.js.txt" data-viteflow-bundle></script><script src="https://cdn.example/c.js.txt" integrity="sha384-x" crossorigin="anonymous" defer="true" data-viteflow-bundle="true"></script>',
				);
			case '/old':
				res.writeHead(301, { location: '/new?from=old' });
				return res.end();
			case '/old-absolute':
				res.writeHead(301, { location: `${siteUrl}/new` });
				return res.end();
			case '/away':
				res.writeHead(302, { location: 'https://example.com/x' });
				return res.end();
			case '/moved?a=1':
				res.writeHead(301, { location: 'https://www.example.com/moved?a=1' });
				return res.end();
			case '/sitemap.xml':
				res.writeHead(200, { 'content-type': 'application/xml' });
				return res.end('<urlset/>');
			case '/logo.png':
				res.writeHead(200, { 'content-type': 'image/png' });
				return res.end(PNG);
			case '/secret':
				return req.headers.cookie?.includes('wf_auth=token')
					? html(200, 'unlocked')
					: html(401, 'password please');
			case '/cookies':
				return html(200, `cookies:[${req.headers.cookie ?? ''}]`);
			default:
				return html(404, 'Not found');
		}
	});
}

before(async () => {
	site = createFakeSite();
	siteUrl = await listen(site);
	vite = await createServer({
		configFile: false,
		appType: 'custom',
		logLevel: 'silent',
		server: { middlewareMode: true, ws: false },
		plugins: [pluginWebflowProxy(`${siteUrl}/ignored/path`)],
	});
	dev = createHttpServer(vite.middlewares);
	devUrl = await listen(dev);
});

after(async () => {
	await vite.close();
	dev.close();
	site.close();
});

test('injects the dev script and strips the live bundle', async () => {
	const res = await browse('/');
	const html = await res.text();
	assert.equal(res.status, 200);
	assert.match(html, /<h1>Home<\/h1>/);
	assert.match(html, /<script type="module" src="\/viteflow\/main\.ts"/);
	assert.doesNotMatch(html, /data-viteflow-bundle/);
});

test('keeps the status of an HTML error page', async () => {
	const res = await browse('/nope');
	assert.equal(res.status, 404);
	assert.match(await res.text(), /Not found/);
});

test('passes redirects to the browser, on localhost when they stay on the site', async () => {
	const relative = await browse('/old');
	assert.equal(relative.status, 301);
	assert.equal(relative.headers.get('location'), '/new?from=old');
	const absolute = await browse('/old-absolute');
	assert.equal(absolute.headers.get('location'), '/new');
	const external = await browse('/away');
	assert.equal(external.headers.get('location'), 'https://example.com/x');
});

test('keeps the browser from caching a redirect under localhost', async () => {
	const res = await browse('/old');
	assert.equal(res.headers.get('cache-control'), 'no-store');
});

test('explains a site that redirects to another origin', async () => {
	const res = await browse('/moved?a=1');
	assert.equal(res.status, 502);
	assert.match(
		await res.text(),
		/set webflowStagingUrl to https:\/\/www\.example\.com/,
	);
});

test('serves other files untouched when a browser opens them directly', async () => {
	const xml = await browse('/sitemap.xml');
	assert.equal(xml.headers.get('content-type'), 'application/xml');
	assert.equal(await xml.text(), '<urlset/>');
	const png = await browse('/logo.png');
	assert.deepEqual(Buffer.from(await png.arrayBuffer()), PNG);
});

test('never sends the browser cookies of localhost to Webflow', async () => {
	const res = await browse('/cookies', {
		headers: { cookie: 'session=private' },
	});
	assert.match(await res.text(), /cookies:\[\]/);
});

test('unlocks a password-protected site', async () => {
	const submit = (pass: string) =>
		browse('/.wf_auth', {
			method: 'POST',
			body: new URLSearchParams({ pass, path: '/secret', page: '/secret' }),
		});
	assert.equal((await browse('/secret')).status, 401);
	await submit('wrong');
	assert.equal((await browse('/secret')).status, 401);

	const unlocked = await submit('open sesame');
	assert.equal(unlocked.status, 302);
	assert.equal(unlocked.headers.get('location'), '/secret');
	const page = await browse('/secret');
	assert.equal(page.status, 200);
	assert.match(await page.text(), /unlocked/);
});

test('does not proxy any other POST', async () => {
	assert.equal((await browse('/', { method: 'POST', body: 'x' })).status, 404);
});

test('answers 502 with the reason when the site is unreachable', async () => {
	const offline = await createServer({
		configFile: false,
		appType: 'custom',
		logLevel: 'silent',
		server: { middlewareMode: true, ws: false },
		plugins: [pluginWebflowProxy('http://127.0.0.1:1')],
	});
	const server = createHttpServer(offline.middlewares);
	const res = await fetch(await listen(server));
	assert.equal(res.status, 502);
	assert.match(await res.text(), /127\.0\.0\.1:1/);
	await offline.close();
	server.close();
});
