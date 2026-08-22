import { marked } from 'marked';
import { escapeTypstText, quoteTypstString } from './markdown-frontmatter.ts';

type MarkdownToken = ReturnType<typeof marked.lexer>[number];

/**
 * Converts CommonMark/GFM markdown into Typst markup for the publish pipeline.
 */
export function markdownToTypst(markdown: string): string {
	const tokens = marked.lexer(markdown, {
		gfm: true,
		breaks: false,
	});
	const rendered = renderTokens(tokens).trim();
	return rendered.length > 0 ? `${rendered}\n` : '';
}

function renderTokens(tokens: MarkdownToken[]): string {
	return tokens.map((token) => renderToken(token)).join('');
}

function renderToken(token: MarkdownToken): string {
	switch (token.type) {
		case 'space':
			return '\n';
		case 'heading':
			return `${'='.repeat(Math.min(token.depth, 6))} ${renderInline(token.tokens ?? [])}\n\n`;
		case 'paragraph':
			return `${renderInline(token.tokens ?? [])}\n\n`;
		case 'text':
			return 'tokens' in token && token.tokens
				? renderInline(token.tokens)
				: escapeTypstText(token.text);
		case 'blockquote':
			return `#quote[${renderTokens(token.tokens ?? []).trim()}]\n\n`;
		case 'list':
			return `${renderList(token)}\n`;
		case 'code':
			return 'text' in token
				? renderCodeBlock(token.text, 'lang' in token && typeof token.lang === 'string' ? token.lang : undefined)
				: '';
		case 'hr':
			return '#line(length: 100%)\n\n';
		case 'table':
			return renderTable(token);
		case 'html':
			return '';
		default:
			if ('tokens' in token && Array.isArray(token.tokens)) {
				return renderInline(token.tokens);
			}
			if ('text' in token && typeof token.text === 'string') {
				return escapeTypstText(token.text);
			}
			return '';
	}
}

function renderList(token: MarkdownToken): string {
	if (!('items' in token) || !Array.isArray(token.items)) {
		return '';
	}
	const marker = 'ordered' in token && token.ordered ? '+' : '-';
	return token.items.map((item) => {
		const nested = 'tokens' in item && Array.isArray(item.tokens) ? item.tokens as MarkdownToken[] : [];
		const body = renderTokens(nested).trim().replaceAll('\n', '\n  ');
		return `${marker} ${body}`;
	}).join('\n');
}

function renderCodeBlock(code: string, lang: string | undefined): string {
	const language = lang?.trim() ?? '';
	const fence = language.length > 0 ? `\`\`\`${language}` : '```';
	return `${fence}\n${code.replace(/\n$/, '')}\n\`\`\`\n\n`;
}

function renderTable(token: MarkdownToken): string {
	if (!('header' in token) || !Array.isArray(token.header) || !('rows' in token) || !Array.isArray(token.rows)) {
		return '';
	}
	const columnCount = token.header.length;
	const headerCells = token.header.map((cell) => {
		const nested = cell && typeof cell === 'object' && 'tokens' in cell && Array.isArray(cell.tokens)
			? cell.tokens as MarkdownToken[]
			: [];
		return `[*${renderInline(nested)}*]`;
	});
	const bodyCells = token.rows.flatMap((row) => {
		if (!Array.isArray(row)) {
			return [];
		}
		return row.map((cell) => {
			const nested = cell && typeof cell === 'object' && 'tokens' in cell && Array.isArray(cell.tokens)
				? cell.tokens as MarkdownToken[]
				: [];
			return `[${renderInline(nested)}]`;
		});
	});
	const cells = [...headerCells, ...bodyCells];
	return `#figure(\n  table(\n    columns: ${columnCount},\n    ${cells.join(',\n    ')},\n  ),\n  caption: [Table],\n)\n\n`;
}

function renderInline(tokens: MarkdownToken[]): string {
	return tokens.map((token) => renderInlineToken(token)).join('');
}

function renderInlineToken(token: MarkdownToken): string {
	switch (token.type) {
		case 'text':
			return escapeTypstText(decodeMarkdownText(token.text));
		case 'strong':
			return `*${renderInline(token.tokens ?? [])}*`;
		case 'em':
			return `_${renderInline(token.tokens ?? [])}_`;
		case 'codespan':
			return `\`${token.text.replaceAll('`', '\\`')}\``;
		case 'link':
			return `#link(${quoteTypstString(token.href)})[${renderInline(token.tokens ?? [])}]`;
		case 'image':
			return `#image(${quoteTypstString(token.href)}, alt: ${quoteTypstString(token.text)})`;
		case 'br':
			return ' \\\n';
		case 'escape':
			return escapeTypstText(token.text);
		case 'del':
			return `#strike[${renderInline(token.tokens ?? [])}]`;
		default:
			if ('tokens' in token && Array.isArray(token.tokens)) {
				return renderInline(token.tokens);
			}
			if ('text' in token && typeof token.text === 'string') {
				return escapeTypstText(decodeMarkdownText(token.text));
			}
			return '';
	}
}

function decodeMarkdownText(text: string): string {
	return text
		.replaceAll('&amp;', '&')
		.replaceAll('&lt;', '<')
		.replaceAll('&gt;', '>')
		.replaceAll('&quot;', '"')
		.replaceAll('&#39;', '\'');
}
