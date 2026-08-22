/**
 * Milkdown Crepe island that edits markdown body only (no YAML fences).
 */
import type { InjectionKey } from 'vue';

export interface MarkdownVisualEditor {
	destroy: () => Promise<unknown> | void;
	replaceBody: (markdown: string) => Promise<void>;
	getMarkdown: () => string;
}

export type CreateMarkdownVisualEditor = (input: {
	root: HTMLElement;
	defaultValue: string;
	onMarkdown: (markdown: string) => void;
}) => Promise<MarkdownVisualEditor>;

export const createMarkdownVisualEditorKey: InjectionKey<CreateMarkdownVisualEditor> = Symbol('createMarkdownVisualEditor');

/**
 * Mounts Crepe in `root` and reports body markdown, ignoring YAML.
 */
export const createCrepeVisualEditor: CreateMarkdownVisualEditor = async(input) => {
	const { Crepe } = await import('@milkdown/crepe');
	await import('@milkdown/crepe/theme/frame.css');
	type CrepeInstance = InstanceType<typeof Crepe>;
	let instance: CrepeInstance | null = null;
	let applyingExternal = false;
	let remountGeneration = 0;
	let lastMarkdown = input.defaultValue;

	async function mount(defaultValue: string): Promise<void> {
		applyingExternal = true;
		try {
			const next = new Crepe({
				root: input.root,
				defaultValue,
			});
			next.on((listener) => {
				listener.markdownUpdated((_ctx, markdown) => {
					if (!applyingExternal) {
						lastMarkdown = markdown;
						input.onMarkdown(markdown);
					}
				});
			});
			await next.create();
			instance = next;
			lastMarkdown = next.getMarkdown();
		}
		finally {
			applyingExternal = false;
		}
	}

	async function discardInstance(): Promise<void> {
		const current = instance;
		instance = null;
		if (current) {
			await current.destroy();
		}
	}

	await mount(input.defaultValue);

	return {
		async destroy() {
			remountGeneration += 1;
			await discardInstance();
		},
		async replaceBody(markdown) {
			const generation = ++remountGeneration;
			await discardInstance();
			if (generation !== remountGeneration) {
				return;
			}
			await mount(markdown);
			if (generation !== remountGeneration) {
				await discardInstance();
			}
		},
		getMarkdown() {
			return instance?.getMarkdown() ?? lastMarkdown;
		},
	};
};
