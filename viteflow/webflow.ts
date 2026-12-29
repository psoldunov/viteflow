/**
 * @file Types for the globals Webflow puts on a published page, and a helper
 * that waits for them. Webflow publishes no types for either global.
 */

type WebflowModules = {
	/** Classic interactions. */
	ix2: { init(): void };
	/** Interactions with GSAP. */
	ix3: {
		/** Resolves once `emit` works. Before that, `emit` silently does nothing. */
		ready(): Promise<void>;
		/** Fires the interactions whose trigger is the custom event `name`. */
		emit(name: string, detail?: unknown, element?: Element | null): void;
	};
};

/** The runtime of webflow.js. Undocumented, so only what viteflow uses is typed. */
export type WebflowRuntime = {
	push(callback: () => void): unknown;
	/** Returns a runtime module, or `undefined` when the page does not use it. */
	require<Name extends keyof WebflowModules>(
		name: Name,
	): WebflowModules[Name] | undefined;
};

/** Webflow's Browser API: https://developers.webflow.com/browser/introduction */
export type WebflowBrowserApi = {
	ready(callback: () => void): void;
	getUserTrackingChoice(): 'allow' | 'deny' | 'none';
	allowUserTracking(options?: { reload?: boolean; activate?: boolean }): void;
	denyUserTracking(options?: { reload?: boolean }): void;
};

declare global {
	/** `locales` from viteflow.config.ts, inlined by vite.config.ts. */
	const __VITEFLOW_LOCALES__: string[];

	interface Window {
		/** A plain callback queue until webflow.js has loaded. */
		Webflow?: Pick<WebflowRuntime, 'push'> & Partial<WebflowRuntime>;
		/** Present only on sites with Analyze or Optimize enabled. */
		wf?: WebflowBrowserApi;
	}
}

/**
 * Runs a callback once Webflow's runtime is ready, at once when it already is.
 *
 * @remarks webflow.js can load in asynchronous chunks, so `Webflow.require` may
 * not exist yet when a route handler runs.
 * @param callback - Receives the runtime.
 */
export function onWebflowReady(
	callback: (webflow: WebflowRuntime) => void,
): void {
	window.Webflow ??= [];
	window.Webflow.push(() => callback(window.Webflow as WebflowRuntime));
}
