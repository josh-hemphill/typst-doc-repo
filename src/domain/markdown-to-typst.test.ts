import { describe, expect, it } from 'vitest';
import { escapeTypstText, parseMarkdownFrontmatter, quoteTypstString } from './markdown-frontmatter.ts';
import { markdownToTypst } from './markdown-to-typst.ts';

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
