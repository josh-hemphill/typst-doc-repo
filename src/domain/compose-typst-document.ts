import type { TypstRuleProgram } from './typst-rule-program.ts';
import { parseMarkdownFrontmatter, quoteTypstString } from './markdown-frontmatter.ts';
import { markdownToTypst } from './markdown-to-typst.ts';
import { generateTypstFromProgram } from './typst-from-program.ts';
import { MARKDOWN_BODY_MARKER } from './workspace-model.ts';

export interface ComposeTypstInput {
	markdown: string;
	program: TypstRuleProgram;
}

export interface ComposedTypstDocument {
	typst: string;
	bodyTypst: string;
	rulesTypst: string;
	diagnostics: string[];
	title: string;
}

/**
 * Composes markdown content and visual Typst rules into one compile unit.
 */
export function composeTypstDocument(input: ComposeTypstInput): ComposedTypstDocument {
	const parsed = parseMarkdownFrontmatter(input.markdown);
	const title = parsed.frontmatter.title?.trim() || 'Untitled';
	const author = parsed.frontmatter.author?.trim() || '';
	const date = parsed.frontmatter.date?.trim() || '';
	const bodyTypst = markdownToTypst(parsed.body);
	const generated = generateTypstFromProgram(input.program);
	const meta = [
		`#let doc-title = ${quoteTypstString(title)}`,
		`#let doc-author = ${quoteTypstString(author)}`,
		`#let doc-date = ${quoteTypstString(date)}`,
		'',
	].join('\n');
	const withBody = generated.source.includes(MARKDOWN_BODY_MARKER)
		? generated.source.replace(MARKDOWN_BODY_MARKER, bodyTypst.trimEnd())
		: `${generated.source}\n${bodyTypst}`;
	return {
		typst: `${meta}${withBody}`,
		bodyTypst,
		rulesTypst: generated.source,
		diagnostics: generated.diagnostics,
		title,
	};
}
