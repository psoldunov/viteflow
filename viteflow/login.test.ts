import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runScript } from './run-script.ts';

const ENV = { WEBFLOW_CLIENT_ID: 'client', WEBFLOW_CLIENT_SECRET: 'secret' };
const TOKEN_REQUEST = 'POST /oauth/access_token';

/**
 * Runs the login script and plays the browser once it prints the link.
 *
 * @param browse - Receives the printed link and follows Webflow's redirect.
 * @param files - Files to create in the working directory.
 * @returns What the script printed, requested and wrote.
 */
async function runLogin(
	browse: (link: URL) => Promise<unknown>,
	files: Record<string, string> = {},
) {
	let visited: Promise<unknown> | undefined;
	const run = await runScript({
		script: 'login.ts',
		env: ENV,
		files,
		answer: (key) =>
			key === TOKEN_REQUEST
				? {
						status: 200,
						body: { token_type: 'bearer', access_token: 'new-token' },
					}
				: undefined,
		onOutput: (output) => {
			const link = output.match(/http\S+\/oauth\/authorize\S+/)?.[0];
			if (link) visited ??= browse(new URL(link));
		},
	});
	await visited;
	return run;
}

/**
 * Builds the address Webflow redirects to after the authorization page.
 *
 * @param link - The authorization link.
 * @param params - Query parameters Webflow adds.
 * @returns The redirect target.
 */
function redirect(link: URL, params: Record<string, string>): string {
	return `${link.searchParams.get('redirect_uri')}?${new URLSearchParams(params)}`;
}

test('saves the token to .env.local without touching the rest', async () => {
	let link: URL | undefined;
	const { exitCode, output, requests, envLocal } = await runLogin(
		async (printed) => {
			link = printed;
			const state = printed.searchParams.get('state') ?? '';
			const forged = await fetch(
				redirect(printed, { code: 'forged', state: 'guess' }),
			);
			assert.equal(forged.status, 400);
			await fetch(redirect(printed, { code: 'good', state }));
		},
		{
			'.env.local': 'WEBFLOW_SITE_ID=site1\nWEBFLOW_OAUTH_TOKEN=old\nVITE_X=$1',
		},
	);
	assert.equal(exitCode, 0, output);

	assert.equal(link?.searchParams.get('response_type'), 'code');
	assert.equal(link?.searchParams.get('client_id'), 'client');
	assert.deepEqual(link?.searchParams.get('scope')?.split(' ').sort(), [
		'assets:write',
		'custom_code:read',
		'custom_code:write',
		'sites:read',
		'sites:write',
	]);
	assert.equal(requests.length, 1);
	assert.deepEqual(JSON.parse(requests[0]?.body ?? ''), {
		client_id: 'client',
		client_secret: 'secret',
		code: 'good',
		grant_type: 'authorization_code',
		redirect_uri: 'http://localhost:8976/callback',
	});
	assert.equal(
		envLocal,
		'WEBFLOW_SITE_ID=site1\nWEBFLOW_OAUTH_TOKEN=new-token\nVITE_X=$1',
	);
	assert.doesNotMatch(output, /new-token|secret/);
});

test('adds the token when .env.local has none', async () => {
	const { envLocal } = await runLogin(
		(link) =>
			fetch(
				redirect(link, {
					code: 'good',
					state: link.searchParams.get('state') ?? '',
				}),
			),
		{ '.env.local': 'WEBFLOW_SITE_ID=site1' },
	);
	assert.equal(
		envLocal,
		'WEBFLOW_SITE_ID=site1\nWEBFLOW_OAUTH_TOKEN=new-token\n',
	);
});

test('fails when the authorization is refused', async () => {
	const { exitCode, output, requests } = await runLogin((link) =>
		fetch(
			redirect(link, {
				error: 'access_denied',
				state: link.searchParams.get('state') ?? '',
			}),
		),
	);
	assert.equal(exitCode, 1);
	assert.match(output, /access_denied/);
	assert.deepEqual(requests, []);
});
