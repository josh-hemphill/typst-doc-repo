export interface MarkdownFrontmatter {
	title?: string;
	author?: string;
	date?: string;
	[key: string]: string | undefined;
}

export interface ParsedMarkdownDocument {
	frontmatter: MarkdownFrontmatter;
	body: string;
}

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

/**
 * Splits optional YAML-like frontmatter from a markdown document.
 */
export function parseMarkdownFrontmatter(markdown: string): ParsedMarkdownDocument {
	const match = FRONTMATTER_RE.exec(markdown);
	if (!match) {
		return { frontmatter: {}, body: markdown };
	}
	const frontmatter = parseSimpleYamlMap(match[1] ?? '');
	return {
		frontmatter,
		body: markdown.slice(match[0].length),
	};
}

/**
 * Parses a flat `key: value` YAML map used by documentation frontmatter.
 */
export function parseSimpleYamlMap(raw: string): MarkdownFrontmatter {
	const result: MarkdownFrontmatter = {};
	for (const line of raw.split(/\r?\n/)) {
		const trimmed = line.trim();
		if (trimmed.length === 0 || trimmed.startsWith('#')) {
			continue;
		}
		const separator = trimmed.indexOf(':');
		if (separator <= 0) {
			continue;
		}
		const key = trimmed.slice(0, separator).trim();
		let value = trimmed.slice(separator + 1).trim();
		if (
			(value.startsWith('"') && value.endsWith('"'))
			|| (value.startsWith('\'') && value.endsWith('\''))
		) {
			value = value.slice(1, -1);
		}
		if (key.length > 0) {
			result[key] = value;
		}
	}
	return result;
}

const TYPST_SPECIALS = /[\\*_`$#<>@[\]]/g;

/**
 * Escapes a markdown text run so Typst markup mode keeps it literal.
 */
export function escapeTypstText(text: string): string {
	return text.replace(TYPST_SPECIALS, (character) => `\\${character}`);
}

/**
 * Quotes a Typst string literal.
 */
export function quoteTypstString(value: string): string {
	return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}
