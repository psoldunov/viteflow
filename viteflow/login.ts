/**
 * @file Gets an OAuth token for your own Webflow app and saves it to
 * .env.local, so that `bun run deploy` can place the script and publish. Run by
 * `bun run login`.
 */
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { getApiUrl, requireEnv, runMain } from './env.ts';
import { assertOk } from './webflow-api.ts';

const ENV_FILE = '.env.local';
const PORT = 8976;

/** Must match the redirect URI registered for the app, character by character. */
const REDIRECT_URI = `http://localhost:${PORT}/callback`;

const SCOPES = [
	'assets:write',
	'sites:read',
	'sites:write',
	'custom_code:read',
	'custom_code:write',
];

/**
 * Builds the link to Webflow's authorization page.
 *
 * @remarks The page is on the API's host without `api.`, in both regions:
 * webflow.com, and eu.webflow.com for EU workspaces.
 * @param clientId - The app's client ID.
 * @param state - Random value Webflow sends back with the code.
 * @returns The link.
 */
function buildAuthorizeUrl(clientId: string, state: string): string {
	const origin = new URL(getApiUrl()).origin.replace('//api.', '//');
	const params = new URLSearchParams({
		response_type: 'code',
		client_id: clientId,
		redirect_uri: REDIRECT_URI,
		scope: SCOPES.join(' '),
		state,
	});
	return `${origin}/oauth/authorize?${params}`;
}

/**
 * Waits on localhost for Webflow to redirect back with an authorization code.
 *
 * @param state - The value sent to the authorization page. A request without it
 * is turned away, so another site can't slip in a code of its own.
 * @param onReady - Called once the server listens.
 * @returns The code.
 * @throws Error when the port is taken or the authorization is refused.
 */
function waitForCode(state: string, onReady: () => void): Promise<string> {
	return new Promise((resolve, reject) => {
		const server = createServer((req, res) => {
			res.setHeader('Connection', 'close');
			const { pathname, searchParams } = new URL(req.url ?? '/', REDIRECT_URI);
			if (pathname !== '/callback' || searchParams.get('state') !== state) {
				res.writeHead(400).end('This is not the login viteflow started.');
				return;
			}
			const code = searchParams.get('code');
			res.end(
				code
					? 'viteflow has access. You can close this tab.'
					: 'Webflow did not grant access. See the terminal.',
			);
			server.close();
			if (code) return resolve(code);
			reject(
				new Error(
					`[viteflow] Webflow did not grant access: ${searchParams.get('error') ?? 'no code returned'}`,
				),
			);
		});
		server.on('error', reject);
		server.listen(PORT, 'localhost', onReady);
	});
}

/**
 * Exchanges an authorization code for an access token.
 *
 * @param clientId - The app's client ID.
 * @param clientSecret - The app's client secret.
 * @param code - The code. Webflow accepts it once.
 * @returns The access token.
 * @throws Error when Webflow refuses the exchange or returns no token.
 */
async function exchangeCode(
	clientId: string,
	clientSecret: string,
	code: string,
): Promise<string> {
	const res = await fetch(new URL('/oauth/access_token', getApiUrl()), {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({
			client_id: clientId,
			client_secret: clientSecret,
			code,
			grant_type: 'authorization_code',
			redirect_uri: REDIRECT_URI,
		}),
	});
	await assertOk('get access token', res);
	const { access_token } = (await res.json()) as { access_token?: string };
	if (!access_token) {
		throw new Error('[viteflow] Webflow returned no access token.');
	}
	return access_token;
}

/**
 * Sets WEBFLOW_OAUTH_TOKEN in .env.local and keeps every other line.
 *
 * @param token - The access token.
 */
async function saveToken(token: string): Promise<void> {
	const line = `WEBFLOW_OAUTH_TOKEN=${token}`;
	const existing = /^WEBFLOW_OAUTH_TOKEN=.*$/m;
	const content = await readFile(ENV_FILE, 'utf8').catch(
		(err: NodeJS.ErrnoException) => {
			if (err.code === 'ENOENT') return '';
			throw err;
		},
	);
	const separator = content === '' || content.endsWith('\n') ? '' : '\n';
	await writeFile(
		ENV_FILE,
		existing.test(content)
			? content.replace(existing, () => line)
			: `${content}${separator}${line}\n`,
		{ mode: 0o600 },
	);
}

/**
 * Logs in through the browser and saves the token.
 *
 * @throws Error when a setting is missing or Webflow refuses.
 */
async function login(): Promise<void> {
	const clientId = requireEnv('WEBFLOW_CLIENT_ID');
	const clientSecret = requireEnv('WEBFLOW_CLIENT_SECRET');
	const state = randomUUID();

	const code = await waitForCode(state, () => {
		console.log(
			`Open this link, pick the site, and approve:\n\n${buildAuthorizeUrl(clientId, state)}\n`,
		);
	});
	await saveToken(await exchangeCode(clientId, clientSecret, code));
	console.log(
		`[viteflow] saved WEBFLOW_OAUTH_TOKEN to ${ENV_FILE}. "bun run deploy" now places the script and publishes to staging.`,
	);
}

await runMain(login);
