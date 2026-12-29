import { VITEFLOW_BUNDLE_MARKER } from './marker.ts';

/** Webflow derives the script's id from this name, so it must stay the same. */
const SCRIPT_NAME = 'viteflow';

/** A site and the credentials to call the Data API for it. */
export type WebflowSite = {
	token: string;
	siteId: string;
	/** Data API base URL, such as `https://api.webflow.com/v2`. */
	apiUrl: string;
};

type AssetFile = {
	name: string;
	/** MD5 of `bytes`, hex-encoded. Webflow requires it. */
	md5: string;
	bytes: Uint8Array<ArrayBuffer>;
};

type CreateAssetResponse = {
	uploadUrl: string;
	uploadDetails: Record<string, string>;
	contentType?: string;
	hostedUrl?: string;
	assetUrl?: string;
};

type AppliedScript = {
	id: string;
	version: string;
	location: 'header' | 'footer';
	attributes?: Record<string, string>;
};

export type CustomDomain = { id: string; url?: string };

/**
 * Explains the errors a deploy commonly runs into.
 *
 * @param status - HTTP status of the failed request.
 * @param body - Its response body.
 * @returns Advice to append to the error message, or an empty string.
 */
function errorHint(status: number, body: string): string {
	if (status === 429) {
		return '\n\n[viteflow] Webflow limits requests, and lets a site be published only once a minute. Wait a minute, then deploy again.';
	}
	if (status === 401) {
		return '\n\n[viteflow] The token is invalid or expired. Run `bun run login` for a new OAuth token, or generate a new site token.';
	}
	if (status !== 403) return '';
	if (body.includes('missing_scopes')) {
		return '\n\n[viteflow] The token lacks a scope. A site token needs assets:write. An OAuth app also needs sites:read, sites:write, custom_code:read and custom_code:write; add them to the app, then run `bun run login` again.';
	}
	if (body.includes('invalid_auth_version')) {
		return '\n\n[viteflow] This token cannot do that. WEBFLOW_OAUTH_TOKEN must come from `bun run login`, WEBFLOW_API_TOKEN must be a v2 site token, and either needs access to the site in WEBFLOW_SITE_ID.';
	}
	return '';
}

/**
 * Throws when a response is not a success.
 *
 * @param label - What was requested, for the message.
 * @param res - The response to check.
 * @throws Error with the status, the body and advice when there is any.
 */
export async function assertOk(label: string, res: Response): Promise<void> {
	if (res.ok) return;
	const body = await res.text();
	throw new Error(
		`[viteflow] ${label} → ${res.status} ${res.statusText}: ${body}${errorHint(res.status, body)}`,
	);
}

/**
 * Sends a Data API request about a site.
 *
 * @param site - The site and credentials.
 * @param method - HTTP method.
 * @param path - Path below `/sites/{id}`.
 * @param body - JSON body, if any.
 * @returns The response, whatever its status.
 */
function send(
	{ token, siteId, apiUrl }: WebflowSite,
	method: string,
	path: string,
	body?: unknown,
): Promise<Response> {
	return fetch(`${apiUrl}/sites/${siteId}${path}`, {
		method,
		headers: {
			Authorization: `Bearer ${token}`,
			accept: 'application/json',
			'content-type': 'application/json',
		},
		body: body === undefined ? undefined : JSON.stringify(body),
	});
}

/**
 * Uploads a file to a site's assets: registers it with Webflow, then posts the
 * bytes to the storage URL Webflow returns.
 *
 * @param site - The site and credentials.
 * @param file - The file.
 * @returns The public URL of the asset.
 * @throws Error when either request fails or Webflow returns no URL.
 */
export async function uploadAsset(
	site: WebflowSite,
	{ name, md5, bytes }: AssetFile,
): Promise<string> {
	const created = await send(site, 'POST', '/assets', {
		fileName: name,
		fileHash: md5,
	});
	await assertOk('create asset', created);
	const asset = (await created.json()) as CreateAssetResponse;

	const form = new FormData();
	for (const [key, value] of Object.entries(asset.uploadDetails)) {
		form.append(key, value);
	}
	form.append(
		'file',
		new Blob([bytes], { type: asset.contentType ?? 'text/plain' }),
		name,
	);
	await assertOk(
		'upload asset',
		await fetch(asset.uploadUrl, { method: 'POST', body: form }),
	);

	const url = asset.hostedUrl ?? asset.assetUrl;
	if (!url) {
		throw new Error('[viteflow] Webflow returned no URL for the asset.');
	}
	return url;
}

/**
 * Puts a hosted script in the site's footer in place of the previous viteflow
 * script. It goes live with the next publish.
 *
 * @remarks Webflow replaces the app's whole list of scripts on each update, so
 * the app's other scripts are read first and sent back unchanged. A registered
 * version can't be overwritten, so each deploy registers a new one.
 * @param site - The site, with an OAuth token.
 * @param url - Public URL of the script.
 * @param integrityHash - Its Subresource Integrity hash.
 * @returns Whether the site had no viteflow script from this app before.
 * @throws Error when a request fails.
 */
export async function applyScript(
	site: WebflowSite,
	url: string,
	integrityHash: string,
): Promise<{ isFirst: boolean }> {
	const version = `1.0.${Date.now()}`;
	const registered = await send(site, 'POST', '/registered_scripts/hosted', {
		hostedLocation: url,
		integrityHash,
		version,
		displayName: SCRIPT_NAME,
	});
	await assertOk('register script', registered);
	const { id } = (await registered.json()) as { id: string };

	const current = await send(site, 'GET', '/custom_code');
	const hasNoCode = current.status === 404;
	if (!hasNoCode) await assertOk('read custom code', current);
	const { scripts = [] } = hasNoCode
		? {}
		: ((await current.json()) as { scripts?: AppliedScript[] });

	const others = scripts.filter((script) => script.id !== id);
	const applied: AppliedScript = {
		id,
		version,
		location: 'footer',
		attributes: { defer: 'true', [VITEFLOW_BUNDLE_MARKER]: 'true' },
	};
	await assertOk(
		'apply script',
		await send(site, 'PUT', '/custom_code', { scripts: [...others, applied] }),
	);
	return { isFirst: others.length === scripts.length };
}

/**
 * Lists the custom domains of a site.
 *
 * @param site - The site, with an OAuth token.
 * @returns The domains.
 * @throws Error when the request fails.
 */
export async function listCustomDomains(
	site: WebflowSite,
): Promise<CustomDomain[]> {
	const res = await send(site, 'GET', '/custom_domains');
	await assertOk('list custom domains', res);
	const { customDomains = [] } = (await res.json()) as {
		customDomains?: CustomDomain[];
	};
	return customDomains;
}

/**
 * Publishes a site to its webflow.io subdomain and the given custom domains.
 *
 * @param site - The site, with an OAuth token.
 * @param customDomains - Custom domains to publish as well.
 * @throws Error when Webflow does not accept the publish.
 */
export async function publishSite(
	site: WebflowSite,
	customDomains: readonly CustomDomain[],
): Promise<void> {
	const res = await send(site, 'POST', '/publish', {
		publishToWebflowSubdomain: true,
		...(customDomains.length > 0 && {
			customDomains: customDomains.map((domain) => domain.id),
		}),
	});
	await assertOk('publish site', res);
}
