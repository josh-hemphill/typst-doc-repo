import { describe, expect, it } from 'vitest';
import { composeTypstDocument } from './compose-typst-document.ts';
import { applyMarkdownBodyEdit } from './markdown-frontmatter.ts';
import { generateTypstFromProgram } from './typst-from-program.ts';
import { createDefaultTypstRuleProgram } from './typst-rule-program.ts';
import { MARKDOWN_BODY_MARKER } from './workspace-model.ts';

describe('typst-from-program', () => {
	it('emits set rules and a markdown body marker', () => {
		const generated = generateTypstFromProgram(createDefaultTypstRuleProgram());
		expect(generated.includesMarkdown).toBe(true);
		expect(generated.source).toContain('#set page(paper: "us-letter"');
		expect(generated.source).toContain('#set text(font: "Libertinus Serif"');
		expect(generated.source).toContain('#outline(title: "Contents"');
		expect(generated.source).toContain(MARKDOWN_BODY_MARKER);
		expect(generated.source).toContain('#pagebreak()');
	});

	it('appends a body marker when include-markdown is missing', () => {
		const generated = generateTypstFromProgram({
			version: 1,
			statements: [{
				kind: 'let-data',
				name: 'classification',
				value: 'Internal',
			}],
		});
		expect(generated.includesMarkdown).toBe(false);
		expect(generated.diagnostics[0]).toMatch(/include-markdown/);
		expect(generated.source).toContain('#let classification = "Internal"');
		expect(generated.source).toContain(MARKDOWN_BODY_MARKER);
	});

	it('renders header/footer and heading show rules', () => {
		const generated = generateTypstFromProgram({
			version: 1,
			statements: [
				{
					kind: 'show-heading',
					sizePt: 16,
					weight: 'bold',
				},
				{
					kind: 'header-footer',
					headerText: 'Product Docs',
					showPageNumber: true,
				},
				{
					kind: 'set-heading-numbering',
					numbering: 'none',
				},
			],
		});
		expect(generated.source).toContain('#show heading: set text(size: 16pt, weight: "bold")');
		expect(generated.source).toContain('#set page(header: align(left)[Product Docs]');
		expect(generated.source).toContain('counter(page).display()');
		expect(generated.source).toContain('#set heading(numbering: none)');
	});
});

describe('composeTypstDocument', () => {
	it('injects frontmatter lets and converted markdown', () => {
		const composed = composeTypstDocument({
			markdown: `---
title: Getting Started
author: Docs
date: 2026-08-21
---

# Hello

Paragraph with **bold**.
`,
			program: createDefaultTypstRuleProgram(),
		});
		expect(composed.title).toBe('Getting Started');
		expect(composed.typst).toContain('#let doc-title = "Getting Started"');
		expect(composed.typst).toContain('#let doc-author = "Docs"');
		expect(composed.typst).toContain('= Hello');
		expect(composed.typst).not.toContain(MARKDOWN_BODY_MARKER);
		expect(composed.typst).toContain('#doc-title');
	});

	it('keeps the frontmatter title after a body-only visual edit', () => {
		const original = `---
title: Release notes
author: Docs team
date: 2026-08-21
---

# Release notes

## Preview engine
`;
		const edited = applyMarkdownBodyEdit(original, `# Release notes

## Preview engine updated
`);
		const composed = composeTypstDocument({
			markdown: edited,
			program: createDefaultTypstRuleProgram(),
		});
		expect(edited.startsWith('---\n')).toBe(true);
		expect(composed.title).toBe('Release notes');
		expect(composed.typst).toContain('#let doc-title = "Release notes"');
	});
});
