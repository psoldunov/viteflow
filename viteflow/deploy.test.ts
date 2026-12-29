import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join, resolve } from 'node:path';
import { text } from 'node:stream/consumers';
import { test } from 'node:test';

const BUNDLE = '(function(){console.log("hi")})();\n';
const SCRIPT = resolve(import.meta.dirname, 'deploy.ts');
const HOSTED_URL = 'https://cdn.prod.website-files.com/site/new.js.txt';

type Deploy = {
	exitCode: number | null;
	output: string;
	/** Every request the fake Webflow received, as `METHOD /path`. */
	requests: string[];
	created: { fileName?: string; fileHash?: string };
	uploaded: string;
};

/**
 * Runs the deploy script against a fake Webflow API and upload host.
 *
 * @param options - `env` overrides the environment, `uploadStatus` is what the
 * upload host answers, and `createError` replaces the create-asset answer.
 * @returns What the script printed and what the fake server received.
 */
async function runDeploy({
	env = {},
	uploadStatus = 201,
	createError,
}: {
	env?: Record<string, string>;
	uploadStatus?: number;
	createError?: { status: number; body: string };
} = {}): Promise<Deploy> {
	const requests: string[] = [];
	const bodies = new Map<string, string>();
	const server = createServer(async (req, res) => {
		const key = `${req.method} ${req.url?.split('?')[0]}`;
		requests.push(key);
		bodies.set(key, await text(req));
		const json = (status: number, body: unknown) => {
			res.writeHead(status, { 'content-type': 'application/json' });
			res.end(JSON.stringify(body));
		};
		if (key === 'POST /v2/sites/site1/assets') {
			if (createError) {
				res.writeHead(createError.status);
				return res.end(createError.body);
			}
			return json(202, {
				id: 'new',
				uploadUrl: `${origin}/upload`,
				uploadDetails: { key: 'k', policy: 'p' },
				contentType: 'text/plain',
				hostedUrl: HOSTED_URL,
			});
		}
		if (key === 'POST /upload') {
			res.writeHead(uploadStatus);
			return res.end();
		}
		if (key === 'GET /v2/sites/site1/assets') {
			return json(200, {
				assets: [{ id: 'live', originalFileName: 'viteflow-bundle-1.js.txt' }],
			});
		}
		return json(200, {});
	});
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

	const parent = resolve(import.meta.dirname, '../.context/tmp');
	await mkdir(parent, { recursive: true });
	const cwd = await mkdtemp(join(parent, 'deploy-'));
	await mkdir(join(cwd, 'dist'));
	await writeFile(join(cwd, 'dist/main.js'), BUNDLE);
	await writeFile(join(cwd, 'viteflow.config.ts'), 'export default {};\n');

	const child = spawn(process.execPath, [SCRIPT], {
		cwd,
		env: {
			PATH: process.env.PATH,
			WEBFLOW_API_URL: `${origin}/v2`,
			WEBFLOW_API_TOKEN: 'token',
			WEBFLOW_SITE_ID: 'site1',
			...env,
		},
	});
	let output = '';
	child.stdout.on('data', (chunk) => {
		output += chunk;
	});
	child.stderr.on('data', (chunk) => {
		output += chunk;
	});
	const exitCode = await new Promise<number | null>((done) =>
		child.on('close', done),
	);
	server.close();
	await rm(cwd, { recursive: true });

	return {
		exitCode,
		output,
		requests,
		created: JSON.parse(bodies.get('POST /v2/sites/site1/assets') || '{}'),
		uploaded: bodies.get('POST /upload') ?? '',
	};
}

test('uploads the bundle and prints its tag, leaving older bundles alone', async () => {
	const deploy = await runDeploy();
	assert.equal(deploy.exitCode, 0, deploy.output);
	assert.deepEqual(deploy.requests, [
		'POST /v2/sites/site1/assets',
		'POST /upload',
	]);
	assert.match(deploy.created.fileName ?? '', /^viteflow-bundle-\d+\.js\.txt$/);
	assert.equal(
		deploy.created.fileHash,
		createHash('md5').update(BUNDLE).digest('hex'),
	);
	assert.ok(deploy.uploaded.includes(BUNDLE));
	assert.ok(
		deploy.output.includes(
			`<script src="${HOSTED_URL}" data-viteflow-bundle defer></script>`,
		),
	);
});

test('fails without printing a tag when the upload is refused', async () => {
	const deploy = await runDeploy({ uploadStatus: 403 });
	assert.equal(deploy.exitCode, 1);
	assert.match(deploy.output, /403/);
	assert.doesNotMatch(deploy.output, /<script/);
});

test('names the missing scope', async () => {
	const deploy = await runDeploy({
		createError: { status: 403, body: '{"code":"missing_scopes"}' },
	});
	assert.equal(deploy.exitCode, 1);
	assert.match(deploy.output, /assets:write/);
});

test('stops before any request when a setting is missing', async () => {
	for (const name of ['WEBFLOW_SITE_ID', 'WEBFLOW_API_TOKEN']) {
		const deploy = await runDeploy({ env: { [name]: '' } });
		assert.equal(deploy.exitCode, 1);
		assert.match(deploy.output, new RegExp(name));
		assert.deepEqual(deploy.requests, []);
	}
});
