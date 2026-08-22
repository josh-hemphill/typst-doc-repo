import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import TypstPreviewPane from './TypstPreviewPane.vue';

const engine = vi.hoisted(() => ({
	status: { value: 'ready' as 'idle' | 'loading' | 'ready' },
	lastError: { value: null as string | null },
	compile: vi.fn(),
}));

vi.mock('@/engines/typst/typst-client', () => ({
	useTypstEngine() {
		return engine;
	},
}));

const vuetifyStubs = {
	VAlert: {
		template: '<div role="alert"><slot /></div>',
	},
	VProgressCircular: {
		template: '<div aria-label="Rendering" />',
	},
};

function createDeferred<T>(): {
	promise: Promise<T>;
	resolve: (value: T) => void;
	reject: (reason?: unknown) => void;
} {
	let resolve!: (value: T) => void;
	let reject!: (reason?: unknown) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

describe('typst preview pane', () => {
	afterEach(() => {
		vi.useRealTimers();
		engine.status.value = 'ready';
		engine.lastError.value = null;
		engine.compile.mockReset();
	});

	it('drops a stale compile after Typst becomes empty', async() => {
		vi.useFakeTimers();
		const first = createDeferred<{ type: 'svg'; svg: string }>();
		engine.compile.mockReturnValueOnce(first.promise);
		const wrapper = mount(TypstPreviewPane, {
			props: {
				typst: '#set page(paper: "us-letter")',
				diagnostics: [],
			},
			global: { stubs: vuetifyStubs },
		});
		await vi.advanceTimersByTimeAsync(400);
		await flushPromises();
		expect(engine.compile).toHaveBeenCalledTimes(1);

		await wrapper.setProps({ typst: '', diagnostics: ['Typst rules JSON is not valid JSON.'] });
		await vi.advanceTimersByTimeAsync(400);
		await flushPromises();
		expect(wrapper.find('.typst-preview').html()).not.toContain('<svg>stale</svg>');

		first.resolve({ type: 'svg', svg: '<svg>stale</svg>' });
		await flushPromises();
		expect(wrapper.find('.typst-preview').html()).not.toContain('<svg>stale</svg>');
		expect(engine.compile).toHaveBeenCalledTimes(1);
		wrapper.unmount();
	});
});
