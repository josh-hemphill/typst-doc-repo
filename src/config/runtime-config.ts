export const HOST_CONTEXT_TIMEOUT_MS = 1_500;
export const CODE_APP_HOST_HINTS = [
	'powerapps.com',
	'powerplatform.com',
	'dynamics.com',
	'appsplatform.us',
	'powerapps.us',
	'powerapps.cn',
] as const;

export type RuntimeKind = 'standalone' | 'hosted';

export interface RuntimeHost {
	kind: RuntimeKind;
	userName?: string;
	userPrincipalName?: string;
	environmentId?: string;
}

export interface PowerAppsHostContextPayload {
	user?: {
		fullName?: string;
		userPrincipalName?: string;
	};
	app?: {
		environmentId?: string;
	};
}

export interface PowerAppsHostModule {
	initialize?: () => Promise<void>;
	getContext?: () => Promise<PowerAppsHostContextPayload>;
}

/**
 * Returns the standalone runtime used by Vite, Pages, and tests.
 */
export function createStandaloneRuntime(): RuntimeHost {
	return { kind: 'standalone' };
}

/**
 * Resolves Power Apps host context, timing out to standalone when the SDK is absent.
 */
export async function resolveRuntimeHost(options: {
	importApp?: () => Promise<PowerAppsHostModule>;
	timeoutMs?: number;
} = {}): Promise<RuntimeHost> {
	const timeoutMs = options.timeoutMs ?? HOST_CONTEXT_TIMEOUT_MS;
	const importApp = options.importApp ?? importPowerAppsApp;
	try {
		const loaded = await Promise.race([
			importApp().then((mod) => ({ kind: 'module' as const, mod })),
			sleep(timeoutMs).then(() => ({ kind: 'timeout' as const })),
		]);
		if (loaded.kind === 'timeout') {
			return createStandaloneRuntime();
		}
		if (typeof loaded.mod.initialize === 'function') {
			await loaded.mod.initialize();
		}
		if (typeof loaded.mod.getContext !== 'function') {
			return createStandaloneRuntime();
		}
		const context = await Promise.race([
			loaded.mod.getContext().then((payload) => ({ kind: 'context' as const, payload })),
			sleep(timeoutMs).then(() => ({ kind: 'timeout' as const })),
		]);
		if (context.kind === 'timeout') {
			return createStandaloneRuntime();
		}
		if (!context.payload.app?.environmentId && !context.payload.user) {
			return createStandaloneRuntime();
		}
		return {
			kind: 'hosted',
			userName: context.payload.user?.fullName,
			userPrincipalName: context.payload.user?.userPrincipalName,
			environmentId: context.payload.app?.environmentId,
		};
	}
	catch {
		return createStandaloneRuntime();
	}
}

/**
 * True on Power Apps / Dataverse hosts, or when `VITE_POWER_APPS_HOST=1`.
 */
export function isLikelyCodeAppHost(
	hostname: string,
	env: { VITE_POWER_APPS_HOST?: string } = {},
): boolean {
	const flag = env.VITE_POWER_APPS_HOST?.trim().toLowerCase();
	if (flag === '1' || flag === 'true') {
		return true;
	}
	const host = hostname.trim().toLowerCase();
	return CODE_APP_HOST_HINTS.some((hint) => host === hint || host.endsWith(`.${hint}`));
}

/**
 * Optional Power Apps SDK entry. Standalone Vite/Pages skip the import so
 * `getContext()` does not wait 1.5s on localhost.
 */
export async function importPowerAppsApp(
	hostname = typeof window === 'undefined' ? '' : window.location.hostname,
): Promise<PowerAppsHostModule> {
	if (!isLikelyCodeAppHost(hostname, import.meta.env)) {
		return {};
	}
	return import('@microsoft/power-apps/app');
}

async function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => {
		window.setTimeout(resolve, ms);
	});
}
