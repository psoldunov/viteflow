import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDispatch } from './router.ts';
import type { RouteContext, RouteModule } from './types.ts';

/**
 * Dispatches one URL against a set of route files and records what ran.
 *
 * @param files - Route file paths, as `import.meta.glob` keys them.
 * @param pathname - The pathname to dispatch.
 * @param locales - Locale subdirectory slugs.
 * @returns The file whose handler ran and its context, or `null` when none did.
 */
async function run(
	files: readonly string[],
	pathname: string,
	locales: readonly string[] = [],
): Promise<{ file: string; ctx: RouteContext } | null> {
	const calls: { file: string; ctx: RouteContext }[] = [];
	const modules: Record<string, RouteModule> = Object.fromEntries(
		files.map((file) => [
			file,
			{
				default: (ctx: RouteContext) => {
					calls.push({ file, ctx });
				},
			},
		]),
	);
	await createDispatch({ modules, locales })(pathname);
	assert.ok(calls.length <= 1, 'at most one route handler runs');
	return calls[0] ?? null;
}

test('maps file names to URLs', async () => {
	const files = [
		'/src/index.ts',
		'/src/about.ts',
		'/src/blog/index.ts',
		'/src/blog/[slug].ts',
		'/src/shop/[id]/edit.ts',
	];
	assert.equal((await run(files, '/'))?.file, '/src/index.ts');
	assert.equal((await run(files, '/about'))?.file, '/src/about.ts');
	assert.equal((await run(files, '/about/'))?.file, '/src/about.ts');
	assert.equal((await run(files, '/blog'))?.file, '/src/blog/index.ts');
	assert.equal(
		(await run(files, '/shop/7/edit'))?.file,
		'/src/shop/[id]/edit.ts',
	);
	assert.equal(await run(files, '/missing'), null);
	assert.equal(await run(files, '/about/team'), null);
});

test('decodes dynamic segments, hyphenated names included', async () => {
	const post = await run(['/src/blog/[post-slug].ts'], '/blog/caf%C3%A9');
	assert.deepEqual(post?.ctx, {
		params: { 'post-slug': 'café' },
		path: '/blog/caf%C3%A9',
		locale: null,
	});
	const malformed = await run(['/src/blog/[slug].ts'], '/blog/100%');
	assert.deepEqual(malformed?.ctx.params, { slug: '100%' });
});

test('treats regex characters in file names as literals', async () => {
	assert.equal(await run(['/src/v1.0.ts'], '/v1x0'), null);
	assert.equal((await run(['/src/v1.0.ts'], '/v1.0'))?.file, '/src/v1.0.ts');
});

test('prefers a literal over a dynamic segment, left to right', async () => {
	const blog = ['/src/blog/[slug].ts', '/src/blog/archive.ts'];
	assert.equal(
		(await run(blog, '/blog/archive'))?.file,
		'/src/blog/archive.ts',
	);
	const shop = [
		'/src/[section]/sale/featured.ts',
		'/src/shop/[category]/[item].ts',
	];
	assert.equal(
		(await run(shop, '/shop/sale/featured'))?.file,
		'/src/shop/[category]/[item].ts',
	);
});

test('prefers a literal when a shorter route sorts between the two', async () => {
	const pages = ['/src/[page].ts', '/src/index.ts', '/src/pricing.ts'];
	assert.equal((await run(pages, '/pricing'))?.file, '/src/pricing.ts');
	const blog = [
		'/src/blog/[slug].ts',
		'/src/blog/index.ts',
		'/src/blog/latest.ts',
	];
	assert.equal((await run(blog, '/blog/latest'))?.file, '/src/blog/latest.ts');
});

test('keeps the first of two files for the same route and still runs the rest', async (t) => {
	const error = t.mock.method(console, 'error', () => {});
	const files = ['/src/blog.ts', '/src/blog/index.ts', '/src/about.ts'];
	assert.equal((await run(files, '/blog'))?.file, '/src/blog.ts');
	assert.equal((await run(files, '/about'))?.file, '/src/about.ts');
	assert.match(
		String(error.mock.calls[0]?.arguments[0]),
		/\/src\/blog\/index\.ts/,
	);

	error.mock.resetCalls();
	await run(['/src/blog/[id].ts', '/src/blog/[slug].ts'], '/blog/7');
	assert.match(
		String(error.mock.calls[0]?.arguments[0]),
		/\[slug\]\.ts skipped/,
	);
});

test('strips a listed locale before matching', async () => {
	const files = ['/src/index.ts', '/src/about.ts', '/src/[slug].ts'];
	const about = await run(files, '/es/about', ['es', 'fr']);
	assert.equal(about?.file, '/src/about.ts');
	assert.deepEqual(about?.ctx, { params: {}, path: '/about', locale: 'es' });
	assert.equal((await run(files, '/es', ['es']))?.file, '/src/index.ts');
	assert.equal((await run(files, '/es/', ['es']))?.ctx.path, '/');
	const unlisted = await run(files, '/de', ['es']);
	assert.deepEqual(unlisted?.ctx, {
		params: { slug: 'de' },
		path: '/de',
		locale: null,
	});
});

test('runs the global handler first, and a throwing handler stops nothing', async (t) => {
	t.mock.method(console, 'error', () => {});
	const order: string[] = [];
	const dispatch = createDispatch({
		globalHandler: ({ path, locale }) => {
			order.push(`global ${path} ${locale}`);
			throw new Error('boom');
		},
		modules: { '/src/about.ts': { default: () => void order.push('about') } },
		locales: ['es'],
	});
	await dispatch('/es/about');
	assert.deepEqual(order, ['global /about es', 'about']);
});
