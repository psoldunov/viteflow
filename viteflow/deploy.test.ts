import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type FakeRequest, runScript } from './run-script.ts';

const BUNDLE = '(function(){console.log("hi")})();\n';
/** `openssl dgst -md5` of `BUNDLE`. */
const BUNDLE_MD5 = '7ac538d22cd1fe0d9649e49ca30b9c6a';
/** `openssl dgst -sha384 -binary | openssl base64` of `BUNDLE`. */
const BUNDLE_SHA384 =
	'aA9IoVW17Vfl8j9ujgjoVlJ1d+OGhi1+rJsZbEqIeyCxyTIjhZZM84DUYhUB2NCf';
const HOSTED_URL = 'https://cdn.prod.website-files.com/site/new.js.txt';
const TAG = `<script src="${HOSTED_URL}" data-viteflow-bundle defer></script>`;

const PASTE_ENV = { WEBFLOW_SITE_ID: 'site1', WEBFLOW_API_TOKEN: 'site-token' };
const OAUTH_ENV = { ...PASTE_ENV, WEBFLOW_OAUTH_TOKEN: 'oauth-token' };

const CREATE_ASSET = 'POST /v2/sites/site1/assets';
const REGISTER = 'POST /v2/sites/site1/registered_scripts/hosted';
const GET_CODE = 'GET /v2/sites/site1/custom_code';
const PUT_CODE = 'PUT /v2/sites/site1/custom_code';
const GET_DOMAINS = 'GET /v2/sites/site1/custom_domains';
const PUBLISH = 'POST /v2/sites/site1/publish';

type Answer = { status: number; body?: unknown };

/**
 * Runs the deploy script against a fake Webflow that accepts everything.
 *
 * @param options - Environment, arguments, and answers that replace the
 * default one for a request key.
 * @returns What the script printed and what the fake Webflow received.
 */
function runDeploy({
	env = PASTE_ENV,
	args = [],
	answers = {},
}: {
	env?: Record<string, string>;
	args?: string[];
	answers?: Record<string, Answer>;
} = {}) {
	return runScript({
		script: 'deploy.ts',
		args,
		env,
		files: { 'dist/main.js': BUNDLE },
		answer: (key, origin) => {
			const defaults: Record<string, Answer> = {
				[CREATE_ASSET]: {
					status: 202,
					body: {
						id: 'new',
						uploadUrl: `${origin}/upload`,
						uploadDetails: { key: 'k', policy: 'p' },
						contentType: 'text/plain',
						hostedUrl: HOSTED_URL,
					},
				},
				'POST /upload': { status: 201 },
				[REGISTER]: { status: 201, body: { id: 'viteflow' } },
				[GET_CODE]: {
					status: 200,
					body: {
						scripts: [
							{ id: 'viteflow', location: 'footer', version: '1.0.1' },
							{ id: 'other', location: 'header', version: '2.0.0' },
						],
					},
				},
				[PUT_CODE]: { status: 200, body: { scripts: [] } },
				[GET_DOMAINS]: {
					status: 200,
					body: { customDomains: [{ id: 'domain1', url: 'example.com' }] },
				},
				[PUBLISH]: { status: 202, body: {} },
			};
			return answers[key] ?? defaults[key];
		},
	});
}

/**
 * Finds the JSON body of a request.
 *
 * @param requests - The requests the fake Webflow received.
 * @param key - Key of the request.
 * @returns The parsed body.
 */
function bodyOf(requests: readonly FakeRequest[], key: string) {
	return JSON.parse(
		requests.find((request) => request.key === key)?.body ?? '',
	);
}

/**
 * Lists the requests in order.
 *
 * @param requests - The requests the fake Webflow received.
 * @returns Their keys.
 */
function keysOf(requests: readonly FakeRequest[]): string[] {
	return requests.map((request) => request.key);
}

test('uploads the bundle and prints its tag, leaving older bundles alone', async () => {
	const { exitCode, output, requests } = await runDeploy();
	assert.equal(exitCode, 0, output);
	assert.deepEqual(keysOf(requests), [CREATE_ASSET, 'POST /upload']);
	assert.equal(requests[0]?.authorization, 'Bearer site-token');
	const asset = bodyOf(requests, CREATE_ASSET);
	assert.match(asset.fileName, /^viteflow-bundle-\d+\.js\.txt$/);
	assert.equal(asset.fileHash, BUNDLE_MD5);
	assert.ok(requests[1]?.body.includes(BUNDLE));
	assert.ok(output.includes(TAG));
});

test('fails without printing a tag when the upload is refused', async () => {
	const { exitCode, output } = await runDeploy({
		answers: { 'POST /upload': { status: 403 } },
	});
	assert.equal(exitCode, 1);
	assert.match(output, /403/);
	assert.doesNotMatch(output, /<script/);
});

test('names the missing scope', async () => {
	const { exitCode, output } = await runDeploy({
		answers: {
			[CREATE_ASSET]: { status: 403, body: { code: 'missing_scopes' } },
		},
	});
	assert.equal(exitCode, 1);
	assert.match(output, /assets:write/);
});

test('stops before any request when a setting is missing or a flag is unknown', async () => {
	for (const name of ['WEBFLOW_SITE_ID', 'WEBFLOW_API_TOKEN']) {
		const { exitCode, output, requests } = await runDeploy({
			env: { ...PASTE_ENV, [name]: '' },
		});
		assert.equal(exitCode, 1);
		assert.match(output, new RegExp(name));
		assert.deepEqual(requests, []);
	}
	const typo = await runDeploy({ env: OAUTH_ENV, args: ['--prod'] });
	assert.equal(typo.exitCode, 1);
	assert.match(typo.output, /--prod/);
	assert.deepEqual(typo.requests, []);
});

test('with an OAuth token, places the script and publishes to staging', async () => {
	const { exitCode, output, requests } = await runDeploy({ env: OAUTH_ENV });
	assert.equal(exitCode, 0, output);
	assert.deepEqual(keysOf(requests), [
		CREATE_ASSET,
		'POST /upload',
		REGISTER,
		GET_CODE,
		PUT_CODE,
		PUBLISH,
	]);
	for (const { key, authorization } of requests) {
		assert.equal(
			authorization,
			key === 'POST /upload' ? undefined : 'Bearer oauth-token',
		);
	}

	const registered = bodyOf(requests, REGISTER);
	assert.equal(registered.hostedLocation, HOSTED_URL);
	assert.equal(registered.integrityHash, `sha384-${BUNDLE_SHA384}`);
	assert.match(registered.version, /^\d+\.\d+\.\d+$/);
	assert.match(registered.displayName, /^[A-Za-z0-9]{1,50}$/);

	const { scripts } = bodyOf(requests, PUT_CODE);
	assert.deepEqual(scripts, [
		{ id: 'other', location: 'header', version: '2.0.0' },
		{
			id: 'viteflow',
			location: 'footer',
			version: registered.version,
			attributes: { defer: 'true', 'data-viteflow-bundle': 'true' },
		},
	]);
	assert.deepEqual(bodyOf(requests, PUBLISH), {
		publishToWebflowSubdomain: true,
	});
	assert.doesNotMatch(output, /<script|Footer Code/);
});

test('--production also publishes the custom domains', async () => {
	const { exitCode, output, requests } = await runDeploy({
		env: OAUTH_ENV,
		args: ['--production'],
	});
	assert.equal(exitCode, 0, output);
	assert.deepEqual(bodyOf(requests, PUBLISH), {
		publishToWebflowSubdomain: true,
		customDomains: ['domain1'],
	});
	assert.match(output, /example\.com/);
});

test('--production changes nothing when it cannot publish to a domain', async () => {
	const noDomain = await runDeploy({
		env: OAUTH_ENV,
		args: ['--production'],
		answers: { [GET_DOMAINS]: { status: 200, body: { customDomains: [] } } },
	});
	assert.equal(noDomain.exitCode, 1);
	assert.match(noDomain.output, /custom domain/);
	assert.deepEqual(keysOf(noDomain.requests), [GET_DOMAINS]);

	const noToken = await runDeploy({ args: ['--production'] });
	assert.equal(noToken.exitCode, 1);
	assert.match(noToken.output, /bun run login/);
	assert.deepEqual(noToken.requests, []);
});

test('the first OAuth deploy stays on staging and says to remove a pasted tag', async () => {
	const answers = { [GET_CODE]: { status: 404, body: { code: 'not_found' } } };
	const staging = await runDeploy({ env: OAUTH_ENV, answers });
	assert.equal(staging.exitCode, 0, staging.output);
	assert.equal(bodyOf(staging.requests, PUT_CODE).scripts.length, 1);
	assert.match(staging.output, /Footer Code/);

	const production = await runDeploy({
		env: OAUTH_ENV,
		args: ['--production'],
		answers,
	});
	assert.equal(production.exitCode, 1);
	assert.deepEqual(bodyOf(production.requests, PUBLISH), {
		publishToWebflowSubdomain: true,
	});
	assert.match(production.output, /not published to your custom domains/);
});

test('warns about a pasted tag even when the first publish fails', async () => {
	const { exitCode, output } = await runDeploy({
		env: OAUTH_ENV,
		answers: {
			[GET_CODE]: { status: 404, body: { code: 'not_found' } },
			[PUBLISH]: { status: 429, body: { code: 'too_many_requests' } },
		},
	});
	assert.equal(exitCode, 1);
	assert.match(output, /Footer Code/);
});

test('falls back to the tag when Webflow refuses the script', async () => {
	const { exitCode, output, requests } = await runDeploy({
		env: OAUTH_ENV,
		answers: { [REGISTER]: { status: 400, body: { message: 'bad URL' } } },
	});
	assert.equal(exitCode, 1);
	assert.match(output, /bad URL/);
	assert.ok(output.includes(TAG));
	assert.match(output, /only if your app has never placed the script/);
	assert.ok(!keysOf(requests).includes(PUBLISH));
});

test('explains the publish rate limit', async () => {
	const { exitCode, output } = await runDeploy({
		env: OAUTH_ENV,
		answers: {
			[PUBLISH]: { status: 429, body: { code: 'too_many_requests' } },
		},
	});
	assert.equal(exitCode, 1);
	assert.match(output, /once a minute/);
	assert.doesNotMatch(output, /<script/);
});
