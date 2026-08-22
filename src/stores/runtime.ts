import type { RuntimeHost } from '@/config/runtime-config.ts';
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { createStandaloneRuntime, resolveRuntimeHost } from '@/config/runtime-config.ts';

/**
 * Tracks whether the studio is running inside a Power Apps Code App host.
 */
export const useRuntimeStore = defineStore('runtime', () => {
	const host = ref<RuntimeHost>(createStandaloneRuntime());
	const resolved = ref(false);

	const kind = computed(() => host.value.kind);
	const isHosted = computed(() => host.value.kind === 'hosted');

	async function ensureResolved(): Promise<RuntimeHost> {
		if (resolved.value) {
			return host.value;
		}
		host.value = await resolveRuntimeHost();
		resolved.value = true;
		return host.value;
	}

	return {
		host,
		kind,
		isHosted,
		resolved,
		ensureResolved,
	};
});
