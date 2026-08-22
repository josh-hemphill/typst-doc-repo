export const HOST_CONTEXT_TIMEOUT_MS = 1_500;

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
 * Optional Power Apps SDK entry. Standalone Vite/Pages have no host, so this
 * returns an empty module. After `pac code init`, replace with a real import of
 * `@microsoft/power-apps/app`.
 */
export async function importPowerAppsApp(): Promise<PowerAppsHostModule> {
	return {};
}

async function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => {
		window.setTimeout(resolve, ms);
	});
}
