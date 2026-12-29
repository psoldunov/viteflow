import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build, type Rolldown } from 'vite';
import { pluginSiteGsap } from './plugin-site-gsap.ts';

/**
 * Bundles a module with the plugin and runs it against a fake page.
 *
 * @param source - The module; it reports through `window.report`.
 * @param globals - Globals the page has.
 * @returns What the module reported and what it logged as errors.
 */
async function runOnPage(
	source: string,
	globals: Record<string, unknown>,
): Promise<{ reported: unknown; errors: string[] }> {
	const [output] = (await build({
		configFile: false,
		logLevel: 'silent',
		build: {
			write: false,
			lib: { entry: 'virtual-entry.ts', formats: ['iife'], name: 'Entry' },
		},
		plugins: [
			{
				name: 'entry',
				resolveId: (id) => (id.endsWith('virtual-entry.ts') ? id : null),
				load: (id) => (id.endsWith('virtual-entry.ts') ? source : null),
			},
			pluginSiteGsap(),
		],
	})) as Rolldown.RolldownOutput[];
	const errors: string[] = [];
	let reported: unknown;
	const window = {
		...globals,
		report: (value: unknown) => {
			reported = value;
		},
	};
	new Function('window', 'console', output?.output[0].code ?? '')(window, {
		error: (message: string) => errors.push(message),
	});
	return { reported, errors };
}

test('resolves gsap imports to the copy on the page', async () => {
	const gsap = { name: 'page gsap' };
	const ScrollTrigger = { name: 'page ScrollTrigger' };
	const { reported, errors } = await runOnPage(
		`import gsapDefault, { gsap } from 'gsap';
		import { ScrollTrigger } from 'gsap/ScrollTrigger';
		window.report([gsapDefault, gsap, ScrollTrigger]);`,
		{ gsap, ScrollTrigger },
	);
	assert.deepEqual(reported, [gsap, gsap, ScrollTrigger]);
	assert.deepEqual(errors, []);
});

test('names a missing plugin and lets the rest of the bundle run', async () => {
	const { reported, errors } = await runOnPage(
		`import { SplitText } from 'gsap/SplitText';
		window.report(String(SplitText));`,
		{},
	);
	assert.equal(reported, 'undefined');
	assert.match(errors[0] ?? '', /window\.SplitText is missing/);
});
