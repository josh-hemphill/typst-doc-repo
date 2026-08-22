import { describe, expect, it } from 'vitest';
import {
	applyMarkdownBodyEdit,
	compactFrontmatter,
	escapeTypstText,
	formatYamlScalar,
	hasFrontmatterValues,
	markdownDocumentsEquivalent,
	parseMarkdownFrontmatter,
	quoteTypstString,
	serializeMarkdownDocument,
} from './markdown-frontmatter.ts';
import { markdownToTypst } from './markdown-to-typst.ts';

const releaseNotes = `---
title: Release notes
author: Docs team
date: 2026-08-21
---

# Release notes

## Preview engine

The browser loads Typst WebAssembly **in a worker after first paint**.
`;

describe('markdown-frontmatter', () => {
	it('reads quoted yaml-like keys', () => {
		const parsed = parseMarkdownFrontmatter(`---
title: "Release Notes"
author: Docs team
# ignored
---

# Hello
`);
		expect(parsed.frontmatter.title).toBe('Release Notes');
		expect(parsed.frontmatter.author).toBe('Docs team');
		expect(parsed.body.trim()).toBe('# Hello');
	});

	it('round-trips title, extra keys, and quoted values', () => {
		const original = `---
title: Release notes
author: Docs team
date: 2026-08-21
extra: kept
note: "say \\"hi\\""
---

# Body
`;
		const parsed = parseMarkdownFrontmatter(original);
		expect(parsed.frontmatter.extra).toBe('kept');
		expect(parsed.frontmatter.note).toBe('say "hi"');
		const serialized = serializeMarkdownDocument(parsed);
		expect(serialized.startsWith('---\n')).toBe(true);
		expect(serialized).toContain('title: Release notes');
		expect(serialized).toContain('extra: kept');
		const again = parseMarkdownFrontmatter(serialized);
		expect(again.frontmatter).toEqual({
			title: 'Release notes',
			author: 'Docs team',
			date: '2026-08-21',
			extra: 'kept',
			note: 'say "hi"',
		});
		expect(again.body.trim()).toBe('# Body');
	});

	it('does not invent a YAML fence when every field is empty', () => {
		expect(hasFrontmatterValues(compactFrontmatter({ title: '  ' }))).toBe(false);
		expect(serializeMarkdownDocument({
			frontmatter: { title: '', author: '' },
			body: '# Hello\n',
		})).toBe('# Hello\n');
	});

	it('keeps frontmatter fences when only the body changes', () => {
		const edited = applyMarkdownBodyEdit(releaseNotes, `# Release notes

## Preview engine updated
`);
		expect(edited.startsWith('---\n')).toBe(true);
		expect(edited).toContain('title: Release notes');
		expect(edited).toContain('## Preview engine updated');
		expect(edited).not.toContain('***');
		expect(parseMarkdownFrontmatter(edited).frontmatter.title).toBe('Release notes');
	});

	it('treats equivalent documents as equal after Crepe-style trailing newlines', () => {
		expect(markdownDocumentsEquivalent(releaseNotes, `${releaseNotes}\n`)).toBe(true);
	});

	it('quotes yaml scalars that are not simple tokens', () => {
		expect(formatYamlScalar('Release notes')).toBe('Release notes');
		expect(formatYamlScalar('say "hi"')).toBe('"say \\"hi\\""');
		expect(formatYamlScalar('label: value')).toBe('"label: value"');
	});

	it('escapes Typst markup characters', () => {
		expect(escapeTypstText('Use #set and $x$')).toBe('Use \\#set and \\$x\\$');
		expect(quoteTypstString('say "hi"')).toBe('"say \\"hi\\""');
	});
});

describe('markdown-to-typst', () => {
	it('maps headings, emphasis, lists, and links', () => {
		const typst = markdownToTypst(`# Title

A **bold** and *italic* word with \`code\`.

- one
- two

1. first

[Docs](https://example.com)
`);
		expect(typst).toContain('= Title');
		expect(typst).toContain('*bold*');
		expect(typst).toContain('_italic_');
		expect(typst).toContain('`code`');
		expect(typst).toContain('- one');
		expect(typst).toContain('+ first');
		expect(typst).toContain('#link("https://example.com")[Docs]');
	});

	it('maps tables, quotes, code fences, and images', () => {
		const typst = markdownToTypst(`> Caution

\`\`\`ts
const x = 1;
\`\`\`

| A | B |
| --- | --- |
| 1 | 2 |

![Logo](./logo.png)
`);
		expect(typst).toContain('#quote[');
		expect(typst).toContain('```ts');
		expect(typst).toContain('#figure(');
		expect(typst).toContain('table(');
		expect(typst).toContain('#image("./logo.png", alt: "Logo")');
	});
});
