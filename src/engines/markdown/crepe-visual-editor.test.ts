import { beforeEach, describe, expect, it, vi } from 'vitest';

interface FakeCrepe {
	defaultValue: string;
	created: boolean;
	destroyed: boolean;
	create: () => Promise<void>;
	destroy: () => Promise<void>;
	getMarkdown: () => string;
	on: (bind: (listener: { markdownUpdated: (handler: unknown) => void }) => void) => void;
}

const crepeState = vi.hoisted(() => ({
	instances: [] as FakeCrepe[],
}));

vi.mock('@milkdown/crepe', () => {
	class Crepe {
		defaultValue: string;
		created = false;
		destroyed = false;

		constructor(input: { defaultValue: string }) {
			this.defaultValue = input.defaultValue;
			crepeState.instances.push(this);
		}

		on(_bind: (listener: { markdownUpdated: (handler: unknown) => void }) => void): void {}

		async create(): Promise<void> {
			await Promise.resolve();
			this.created = true;
		}

		async destroy(): Promise<void> {
			await Promise.resolve();
			this.destroyed = true;
		}

		getMarkdown(): string {
			return this.defaultValue;
		}
	}

	return { Crepe };
});

vi.mock('@milkdown/crepe/theme/frame.css', () => ({}));

describe('crepe visual editor remounts', () => {
	beforeEach(() => {
		crepeState.instances.length = 0;
	});

	it('keeps only the latest Crepe instance when replaceBody overlaps', async() => {
		const { createCrepeVisualEditor } = await import('./crepe-visual-editor.ts');
		const root = document.createElement('div');
		const editor = await createCrepeVisualEditor({
			root,
			defaultValue: '# first\n',
			onMarkdown: () => {},
		});

		const firstReplace = editor.replaceBody('# second\n');
		const secondReplace = editor.replaceBody('# third\n');
		await Promise.all([firstReplace, secondReplace]);

		const live = crepeState.instances.filter((instance) => instance.created && !instance.destroyed);
		expect(live).toHaveLength(1);
		expect(live[0]?.defaultValue).toBe('# third\n');
		expect(editor.getMarkdown()).toBe('# third\n');
	});

	it('discards an in-flight remount after destroy', async() => {
		const { createCrepeVisualEditor } = await import('./crepe-visual-editor.ts');
		const root = document.createElement('div');
		const editor = await createCrepeVisualEditor({
			root,
			defaultValue: '# first\n',
			onMarkdown: () => {},
		});

		const replace = editor.replaceBody('# second\n');
		await editor.destroy();
		await replace;

		const live = crepeState.instances.filter((instance) => instance.created && !instance.destroyed);
		expect(live).toHaveLength(0);
	});
});
