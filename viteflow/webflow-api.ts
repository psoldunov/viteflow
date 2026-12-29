const DEFAULT_API_URL = 'https://api.webflow.com/v2';

type CreateAssetResponse = {
	uploadUrl: string;
	uploadDetails: Record<string, string>;
	contentType?: string;
	hostedUrl?: string;
	assetUrl?: string;
};

type UploadAssetOptions = {
	token: string;
	siteId: string;
	fileName: string;
	/** MD5 of `bytes`, hex-encoded. Webflow requires it. */
	md5: string;
	bytes: Uint8Array<ArrayBuffer>;
	/** API base URL. An EU-hosted site needs `https://api.eu.webflow.com/v2`. */
	apiUrl?: string;
};

/**
 * Explains the two authorization errors a deploy token commonly runs into.
 *
 * @param status - HTTP status of the failed request.
 * @param body - Its response body.
 * @returns Advice to append to the error message, or an empty string.
 */
function authHint(status: number, body: string): string {
	if (status !== 403) return '';
	if (body.includes('missing_scopes')) {
		return '\n\n[viteflow] The token lacks a scope. Generate a new one with assets:write.';
	}
	if (body.includes('invalid_auth_version')) {
		return (
			'\n\n[viteflow] Either WEBFLOW_SITE_ID is a site this token cannot access, ' +
			'or the token is a legacy v1 token. Generate a new one at ' +
			'Webflow → Site Settings → Apps & Integrations → API access.'
		);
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
async function assertOk(label: string, res: Response): Promise<void> {
	if (res.ok) return;
	const body = await res.text();
	throw new Error(
		`[viteflow] ${label} → ${res.status} ${res.statusText}: ${body}${authHint(res.status, body)}`,
	);
}

/**
 * Uploads a file to a site's assets: registers it with Webflow, then posts the
 * bytes to the storage URL Webflow returns.
 *
 * @param options - Credentials, target site and file.
 * @returns The public URL of the asset.
 * @throws Error when either request fails or Webflow returns no URL.
 */
export async function uploadAsset({
	token,
	siteId,
	fileName,
	md5,
	bytes,
	apiUrl = DEFAULT_API_URL,
}: UploadAssetOptions): Promise<string> {
	const created = await fetch(`${apiUrl}/sites/${siteId}/assets`, {
		method: 'POST',
		headers: {
			Authorization: `Bearer ${token}`,
			accept: 'application/json',
			'content-type': 'application/json',
		},
		body: JSON.stringify({ fileName, fileHash: md5 }),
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
		fileName,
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
