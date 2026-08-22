import type { TypstRuleProgram, TypstRuleStatement } from './typst-rule-program.ts';
import { escapeTypstText, quoteTypstString } from './markdown-frontmatter.ts';
import { MARKDOWN_BODY_MARKER } from './workspace-model.ts';

export interface GeneratedTypstRules {
	source: string;
	includesMarkdown: boolean;
	diagnostics: string[];
}

/**
 * Compiles a Blockly IR program into committed Typst rules.
 */
export function generateTypstFromProgram(program: TypstRuleProgram): GeneratedTypstRules {
	const diagnostics: string[] = [];
	const lines = [
		'// Generated from visual Typst rules. Edit the Blockly program, not this file.',
		'',
	];
	let includesMarkdown = false;

	for (const statement of program.statements) {
		if (statement.kind === 'include-markdown') {
			includesMarkdown = true;
			lines.push(MARKDOWN_BODY_MARKER);
			lines.push('');
			continue;
		}
		lines.push(...renderStatement(statement, diagnostics));
		lines.push('');
	}

	if (!includesMarkdown) {
		diagnostics.push('No include-markdown block; the markdown body will be appended after the rules.');
		lines.push(MARKDOWN_BODY_MARKER);
		lines.push('');
	}

	return {
		source: `${lines.join('\n').trim()}\n`,
		includesMarkdown,
		diagnostics,
	};
}

function renderStatement(statement: TypstRuleStatement, diagnostics: string[]): string[] {
	switch (statement.kind) {
		case 'set-page': {
			const numbering = statement.numbering === 'none'
				? 'none'
				: quoteTypstString(statement.numbering);
			return [
				`#set page(paper: ${quoteTypstString(statement.paper)}, margin: ${statement.marginMm}mm, numbering: ${numbering})`,
			];
		}
		case 'set-text':
			return [
				`#set text(font: ${quoteTypstString(statement.font)}, size: ${statement.sizePt}pt, lang: ${quoteTypstString(statement.lang)})`,
			];
		case 'set-par': {
			const indent = statement.firstLineIndentEm === 0
				? '0em'
				: `${statement.firstLineIndentEm}em`;
			return [
				`#set par(justify: ${statement.justify}, leading: ${statement.leadingEm}em, first-line-indent: ${indent})`,
			];
		}
		case 'set-heading-numbering': {
			const numbering = statement.numbering === 'none'
				? 'none'
				: quoteTypstString(statement.numbering);
			return [`#set heading(numbering: ${numbering})`];
		}
		case 'show-heading':
			return [
				`#show heading: set text(size: ${statement.sizePt}pt, weight: ${quoteTypstString(statement.weight)})`,
			];
		case 'document-meta':
			if (!statement.showCover) {
				return [];
			}
			return [
				'#align(center)[',
				'  #text(size: 24pt, weight: "bold")[#doc-title]',
				'  #v(0.6em)',
				'  #text(size: 12pt)[#doc-author]',
				'  #v(0.25em)',
				'  #text(size: 10pt)[#doc-date]',
				']',
				'#v(1.5em)',
			];
		case 'outline':
			return [
				`#outline(title: ${quoteTypstString(statement.title)}, depth: ${statement.depth}, indent: auto)`,
			];
		case 'pagebreak':
			return ['#pagebreak()'];
		case 'header-footer': {
			const header = statement.headerText.trim().length > 0
				? `align(left)[${escapeTypstText(statement.headerText)}]`
				: 'none';
			const footer = statement.showPageNumber
				? 'context[#align(center)[#counter(page).display()]]'
				: 'none';
			if (header === 'none' && footer === 'none') {
				diagnostics.push('Header/footer block has nothing to show.');
			}
			return [`#set page(header: ${header}, footer: ${footer})`];
		}
		case 'let-data':
			return [`#let ${sanitizeIdent(statement.name)} = ${quoteTypstString(statement.value)}`];
		case 'include-markdown':
			return [MARKDOWN_BODY_MARKER];
	}
}

function sanitizeIdent(name: string): string {
	return name.replaceAll('-', '_');
}
