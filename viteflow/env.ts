/** @file Settings the deploy and login scripts read from the environment. */

/**
 * Reads a required setting.
 *
 * @param name - The variable's name.
 * @returns Its trimmed value.
 * @throws Error when it is unset or blank.
 */
export function requireEnv(name: string): string {
	const value = process.env[name]?.trim();
	if (!value) {
		throw new Error(`[viteflow] Missing ${name}. Add it to .env.local.`);
	}
	return value;
}

/**
 * Reads the base URL of Webflow's Data API.
 *
 * @returns `WEBFLOW_API_URL`, or the default for sites outside the EU region.
 */
export function getApiUrl(): string {
	return process.env.WEBFLOW_API_URL?.trim() || 'https://api.webflow.com/v2';
}

/**
 * Runs a script's main function and turns an error into a message and exit
 * code 1.
 *
 * @param main - The function to run.
 */
export async function runMain(main: () => Promise<void>): Promise<void> {
	try {
		await main();
	} catch (err) {
		console.error(err instanceof Error ? err.message : err);
		process.exitCode = 1;
	}
}
