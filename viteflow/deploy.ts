/**
 * @file Uploads dist/main.js to Webflow as a site asset. With
 * WEBFLOW_OAUTH_TOKEN set it also puts the script on the site and publishes;
 * without it, it prints the script tag to paste. Run by `bun run deploy`, after
 * the build.
 */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { getApiUrl, requireEnv, runMain } from './env.ts';
import { VITEFLOW_BUNDLE_MARKER } from './marker.ts';
import {
	applyScript,
	type CustomDomain,
	listCustomDomains,
	publishSite,
	uploadAsset,
	type WebflowSite,
} from './webflow-api.ts';

const ASSET_PREFIX = 'viteflow-bundle-';
const BUNDLE_PATH = 'dist/main.js';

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
 * Prints the script tag and where to paste it.
 *
 * @param url - Public URL of the bundle.
 */
function printTag(url: string): void {
	console.log(`
Paste this over the old viteflow tag in Webflow → Site Settings → Custom Code →
Footer Code, then save and publish:

<script src="${url}" ${VITEFLOW_BUNDLE_MARKER} defer></script>

The live site keeps using the previous ${ASSET_PREFIX}* asset until you publish.
After that you can delete it in the Assets panel, or keep it to roll back.
`);
}

/**
 * Puts the uploaded bundle on the site and publishes it. When Webflow refuses
 * the script, prints its tag instead, so that the upload is not wasted.
 *
 * @remarks The first deploy reaches only staging: a tag pasted earlier would
 * run the code twice, and Webflow's API can't see or remove it.
 * @param site - The site, with an OAuth token.
 * @param url - Public URL of the bundle.
 * @param bytes - The bundle.
 * @param customDomains - Custom domains to publish besides staging.
 * @throws Error when a request fails, or when custom domains were left out.
 */
async function placeAndPublish(
	site: WebflowSite,
	url: string,
	bytes: Uint8Array,
	customDomains: readonly CustomDomain[],
): Promise<void> {
	const sha384 = createHash('sha384').update(bytes).digest('base64');
	let isFirst: boolean;
	try {
		({ isFirst } = await applyScript(site, url, `sha384-${sha384}`));
	} catch (err) {
		printTag(url);
		console.log(
			'Paste it only if your app has never placed the script on this site. If it has, the code would run twice: deploy again instead.\n',
		);
		throw err;
	}

	if (isFirst) {
		console.log(
			'[viteflow] This is the first deploy through your app. If you pasted a viteflow tag into Footer Code before, delete it, or the code runs twice.',
		);
	}
	const domains = isFirst ? [] : customDomains;
	await publishSite(site, domains);
	const names = domains.map((domain) => domain.url ?? domain.id);
	console.log(
		`[viteflow] publishing to ${['webflow.io staging', ...names].join(', ')}.`,
	);
	if (isFirst && customDomains.length > 0) {
		throw new Error(
			'[viteflow] The first deploy was not published to your custom domains. Check staging, then run the same command again.',
		);
	}
}

/**
 * Deploys the bundle.
 *
 * @remarks Older bundles are left in place on purpose: the live site loads the
 * previous one until the site is published with the new one.
 * @throws Error when a setting is missing or a request fails.
 */
async function deploy(): Promise<void> {
	const { production } = parseArgs({
		options: { production: { type: 'boolean', default: false } },
	}).values;
	const siteId = requireEnv('WEBFLOW_SITE_ID');
	const oauthToken = process.env.WEBFLOW_OAUTH_TOKEN?.trim();
	if (production && !oauthToken) {
		throw new Error(
			'[viteflow] --production needs an OAuth token. Run `bun run login` first.',
		);
	}
	const site: WebflowSite = {
		siteId,
		token: oauthToken || requireEnv('WEBFLOW_API_TOKEN'),
		apiUrl: getApiUrl(),
	};
	const bytes = await readBundle();

	const customDomains = production ? await listCustomDomains(site) : [];
	if (production && customDomains.length === 0) {
		throw new Error(
			'[viteflow] This site has no custom domain to publish to. Deploy without --production.',
		);
	}

	console.log(
		`[viteflow] uploading ${BUNDLE_PATH} (${(bytes.byteLength / 1024).toFixed(1)} KB)…`,
	);
	const url = await uploadAsset(site, {
		name: `${ASSET_PREFIX}${Date.now()}.js.txt`,
		md5: createHash('md5').update(bytes).digest('hex'),
		bytes,
	});
	if (!oauthToken) return printTag(url);

	await placeAndPublish(site, url, bytes, customDomains);
}

await runMain(deploy);
