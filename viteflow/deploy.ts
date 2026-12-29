/**
 * @file Uploads dist/main.js to Webflow as a site asset and prints the script
 * tag to paste. Run by `bun run deploy`, after the build.
 */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { VITEFLOW_BUNDLE_MARKER } from './marker.ts';
import { uploadAsset } from './webflow-api.ts';

const ASSET_PREFIX = 'viteflow-bundle-';
const BUNDLE_PATH = 'dist/main.js';

/**
 * Reads a required setting from the environment.
 *
 * @param name - The variable's name.
 * @returns Its trimmed value.
 * @throws Error when it is unset or blank.
 */
function requireEnv(name: string): string {
	const value = process.env[name]?.trim();
	if (!value) {
		throw new Error(`[viteflow] Missing ${name}. Add it to .env.local.`);
	}
	return value;
}

/**
 * Reads the built bundle.
 *
 * @returns Its bytes.
 * @throws Error when there is no build yet.
 */
async function readBundle(): Promise<Uint8Array<ArrayBuffer>> {
	try {
		return new Uint8Array(await readFile(BUNDLE_PATH));
	} catch (cause) {
		throw new Error(
			`[viteflow] Could not read ${BUNDLE_PATH}. Run "bun run deploy", which builds first.`,
			{ cause },
		);
	}
}

/**
 * Uploads the bundle and prints its tag.
 *
 * @remarks Older bundles are left in place on purpose: the live site loads the
 * previous one until the new tag is pasted and published.
 */
async function deploy(): Promise<void> {
	const siteId = requireEnv('WEBFLOW_SITE_ID');
	const token = requireEnv('WEBFLOW_API_TOKEN');
	const bytes = await readBundle();

	console.log(
		`[viteflow] uploading ${BUNDLE_PATH} (${(bytes.byteLength / 1024).toFixed(1)} KB)…`,
	);
	const url = await uploadAsset({
		token,
		siteId,
		fileName: `${ASSET_PREFIX}${Date.now()}.js.txt`,
		md5: createHash('md5').update(bytes).digest('hex'),
		bytes,
		apiUrl: process.env.WEBFLOW_API_URL?.trim() || undefined,
	});

	console.log(`
Paste this over the old viteflow tag in Webflow → Site Settings → Custom Code →
Footer Code, then save and publish:

<script src="${url}" ${VITEFLOW_BUNDLE_MARKER} defer></script>

The live site keeps using the previous ${ASSET_PREFIX}* asset until you publish.
After that you can delete it in the Assets panel, or keep it to roll back.
`);
}

try {
	await deploy();
} catch (err) {
	console.error(err instanceof Error ? err.message : err);
	process.exitCode = 1;
}
