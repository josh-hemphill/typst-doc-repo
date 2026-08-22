import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToast } from '@/composables/use-toast';
import { REMOTE_NOT_FOUND_MESSAGE } from '@/domain/remote-error.ts';
import { useWorkspaceStore } from '@/stores/workspace.ts';
import AppShell from './AppShell.vue';

const boot = vi.hoisted(() => ({
	choose: vi.fn(),
}));

vi.mock('vue-router', () => ({
	useRoute: () => ({ query: {} }),
	useRouter: () => ({ replace: vi.fn(async() => {}) }),
}));

vi.mock('vuetify', () => ({
	useDisplay: () => ({ mdAndUp: { value: true } }),
}));

vi.mock('@/engines/typst/typst-client', () => ({
	useTypstEngine: () => ({
		status: { value: 'idle' },
		lastError: { value: null },
		compile: vi.fn(),
		compileMode: { value: 'worker' },
	}),
}));

vi.mock('@/domain/workspace-recent.ts', async(importOriginal) => {
	const actual = await importOriginal<typeof import('@/domain/workspace-recent.ts')>();
	return {
		...actual,
		chooseWorkspaceBoot: (...args: unknown[]) => boot.choose(...args),
	};
});

vi.mock('@/adapters/dataverse-recents.ts', () => ({
	createWorkspaceRecentsPort: () => ({
		list: async() => [],
		upsert: async() => ({
			title: '',
			source: { kind: 'github', github: { owner: 'acme', repo: 'docs', ref: 'main', rootPath: 'workspace' } },
			lastOpenedAt: 0,
		}),
	}),
	createNoopRecentsPort: () => ({
		list: async() => [],
		upsert: async() => ({
			title: '',
			source: { kind: 'github', github: { owner: 'acme', repo: 'docs', ref: 'main', rootPath: 'workspace' } },
			lastOpenedAt: 0,
		}),
	}),
}));

vi.mock('@/generated/services/WorkspaceRecentService.ts', () => ({
	WorkspaceRecentService: {},
}));

const vuetifyStubs = {
	VApp: { template: '<div><slot /></div>' },
	VAppBar: { template: '<header><slot /></header>' },
	VAppBarTitle: { template: '<div><slot /></div>' },
	VAppBarNavIcon: { template: '<button type="button">menu</button>' },
	VMain: { template: '<div><slot /></div>' },
	VNavigationDrawer: { template: '<nav><slot /></nav>' },
	VProgressLinear: { template: '<div />' },
	VProgressCircular: { template: '<div aria-label="Loading workspace" />' },
	VChip: { template: '<span><slot /></span>' },
	VBtn: { template: '<button type="button"><slot /></button>' },
	VMenu: { template: '<div><slot /><slot name="activator" :props="{}" /></div>' },
	VList: { template: '<div><slot /></div>' },
	VListItem: { template: '<div><slot /></div>' },
	VListSubheader: { template: '<div><slot /></div>' },
	VDivider: { template: '<hr>' },
	VBanner: { template: '<div><slot /><slot name="actions" /></div>' },
	VTooltip: { template: '<div><slot /><slot name="activator" :props="{}" /></div>' },
};

describe('appShell boot', () => {
	beforeEach(() => {
		localStorage.clear();
		sessionStorage.clear();
		setActivePinia(createPinia());
		boot.choose.mockReset();
		useToast().dismiss();
	});

	afterEach(() => {
		useToast().dismiss();
	});

	it('toasts a mapped remote error and opens connect when boot load fails', async() => {
		boot.choose.mockReturnValue({
			kind: 'link',
			link: {
				source: {
					kind: 'gitlab',
					gitlab: {
						origin: 'https://gitlab.example.com',
						projectPath: 'pub/handbook',
						ref: 'main',
						rootPath: 'workspace',
					},
				},
			},
		});
		const pinia = createPinia();
		setActivePinia(pinia);
		const store = useWorkspaceStore();
		vi.spyOn(store, 'openWorkspaceLink').mockRejectedValue(new Error('GitLab API 404: Not Found'));
		const wrapper = mount(AppShell, {
			global: {
				plugins: [pinia],
				stubs: {
					...vuetifyStubs,
					WorkspaceFileTree: true,
					ConfirmDialog: true,
					AppToast: true,
					ConnectRepoDialog: {
						props: ['modelValue'],
						template: '<div v-if="modelValue" data-testid="connect-dialog">connect</div>',
					},
				},
			},
		});
		await flushPromises();
		expect(useToast().message.value).toBe(REMOTE_NOT_FOUND_MESSAGE);
		expect(wrapper.get('[data-testid="connect-dialog"]').text()).toContain('connect');
		expect(wrapper.get('#main-content').text()).toBeTruthy();
		wrapper.unmount();
	});
});
