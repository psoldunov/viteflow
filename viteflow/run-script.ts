/** @file Test helper: runs a viteflow script against a fake Webflow. */
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { text } from 'node:stream/consumers';

export type FakeRequest = {
	/** `METHOD /path`, without the query. */
	key: string;
	authorization: string | undefined;
	body: string;
};

type RunOptions = {
	/** File name of the script in `viteflow/`. */
	script: string;
	args?: string[];
	env?: Record<string, string>;
	/** Files to create in the script's working directory. */
	files?: Record<string, string>;
	/** Answers a request by its key. An unknown request gets a 500. */
	answer: (
		key: string,
		origin: string,
	) => { status: number; body?: unknown } | undefined;
	/** Called with everything printed so far, on each new chunk. */
	onOutput?: (output: string) => void;
};

/**
 * Runs a script in a temporary directory, with `WEBFLOW_API_URL` pointing at a
 * fake server.
 *
 * @param options - The script, its environment and the fake answers.
 * @returns The exit code, the output, the requests the fake server received,
 * and the content of `.env.local` afterwards.
 */
export async function runScript({
	script,
	args = [],
	env = {},
	files = {},
	answer,
	onOutput,
}: RunOptions): Promise<{
	exitCode: number | null;
	output: string;
	requests: FakeRequest[];
	envLocal: string;
}> {
	const requests: FakeRequest[] = [];
	const server = createServer(async (req, res) => {
		const key = `${req.method} ${req.url?.split('?')[0]}`;
		const { authorization } = req.headers;
		requests.push({ key, authorization, body: await text(req) });
		const { status, body } = answer(key, origin) ?? { status: 500 };
		res.writeHead(status, { 'content-type': 'application/json' });
		res.end(body === undefined ? undefined : JSON.stringify(body));
	});
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

	const parent = resolve(import.meta.dirname, '../.context/tmp');
	await mkdir(parent, { recursive: true });
	const cwd = await mkdtemp(join(parent, 'script-'));
	for (const [name, content] of Object.entries(files)) {
		await mkdir(dirname(join(cwd, name)), { recursive: true });
		await writeFile(join(cwd, name), content);
	}

	const child = spawn(
		process.execPath,
		[resolve(import.meta.dirname, script), ...args],
		{
			cwd,
			env: {
				PATH: process.env.PATH,
				WEBFLOW_API_URL: `${origin}/v2`,
				...env,
			},
		},
	);
	let output = '';
	for (const stream of [child.stdout, child.stderr]) {
		stream.on('data', (chunk) => {
			output += chunk;
			onOutput?.(output);
		});
	}
	const exitCode = await new Promise<number | null>((done) =>
		child.on('close', done),
	);
	const envLocal = await readFile(join(cwd, '.env.local'), 'utf8').catch(
		() => '',
	);
	server.close();
	await rm(cwd, { recursive: true });
	return { exitCode, output, requests, envLocal };
}
