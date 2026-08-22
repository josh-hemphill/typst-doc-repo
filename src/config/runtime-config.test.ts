import { describe, expect, it, vi } from 'vitest';
import { createStandaloneRuntime, importPowerAppsApp, isLikelyCodeAppHost, resolveRuntimeHost } from './runtime-config.ts';

describe('resolveRuntimeHost', () => {
	it('returns standalone when the Power Apps module is missing', async() => {
		await expect(resolveRuntimeHost({
			importApp: async() => ({}),
		})).resolves.toEqual(createStandaloneRuntime());
	});

	it('returns hosted context when getContext resolves', async() => {
		const host = await resolveRuntimeHost({
			importApp: async() => ({
				async initialize() {},
				async getContext() {
					return {
						user: { fullName: 'Ada', userPrincipalName: 'ada@contoso.com' },
						app: { environmentId: 'env-1' },
					};
				},
			}),
		});
		expect(host).toEqual({
			kind: 'hosted',
			userName: 'Ada',
			userPrincipalName: 'ada@contoso.com',
			environmentId: 'env-1',
		});
	});

	it('times out to standalone when the SDK import never settles', async() => {
		vi.useFakeTimers();
		const pending = resolveRuntimeHost({
			timeoutMs: 20,
			importApp: async() => new Promise(() => {}),
		});
		await vi.advanceTimersByTimeAsync(25);
		await expect(pending).resolves.toEqual(createStandaloneRuntime());
		vi.useRealTimers();
	});

	it('times out to standalone when getContext never settles', async() => {
		vi.useFakeTimers();
		const pending = resolveRuntimeHost({
			timeoutMs: 20,
			importApp: async() => ({
				getContext: async() => new Promise(() => {}),
			}),
		});
		await vi.advanceTimersByTimeAsync(25);
		await expect(pending).resolves.toEqual(createStandaloneRuntime());
		vi.useRealTimers();
	});
});

describe('isLikelyCodeAppHost', () => {
	it('matches Power Apps hostnames and the explicit Vite flag', () => {
		expect(isLikelyCodeAppHost('localhost')).toBe(false);
		expect(isLikelyCodeAppHost('apps.powerapps.com')).toBe(true);
		expect(isLikelyCodeAppHost('contoso.crm.dynamics.com')).toBe(true);
		expect(isLikelyCodeAppHost('localhost', { VITE_POWER_APPS_HOST: '1' })).toBe(true);
		expect(isLikelyCodeAppHost('notpowerapps.com')).toBe(false);
	});

	it('skips the Power Apps SDK import on localhost', async() => {
		await expect(importPowerAppsApp('localhost')).resolves.toEqual({});
	});
});
