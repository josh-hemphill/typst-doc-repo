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

export const MARKDOWN_FRONTMATTER_FIELDS = ['title', 'author', 'date'] as const;

export type MarkdownFrontmatterField = (typeof MARKDOWN_FRONTMATTER_FIELDS)[number];

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;
const SIMPLE_YAML_SCALAR_RE = /^[A-Za-z0-9](?:[A-Za-z0-9 .,_/-]*[A-Za-z0-9])?$/;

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
		const value = unquoteYamlScalar(trimmed.slice(separator + 1).trim());
		if (key.length > 0) {
			result[key] = value;
		}
	}
	return result;
}

/**
 * True when any frontmatter value is non-empty after trim.
 */
export function hasFrontmatterValues(frontmatter: MarkdownFrontmatter): boolean {
	return Object.values(frontmatter).some((value) => typeof value === 'string' && value.trim().length > 0);
}

/**
 * Drops blank frontmatter keys so empty fields do not invent a YAML fence.
 */
export function compactFrontmatter(frontmatter: MarkdownFrontmatter): MarkdownFrontmatter {
	const result: MarkdownFrontmatter = {};
	for (const key of orderedFrontmatterKeys(frontmatter)) {
		const value = frontmatter[key];
		if (typeof value !== 'string') {
			continue;
		}
		const trimmed = value.trim();
		if (trimmed.length > 0) {
			result[key] = trimmed;
		}
	}
	return result;
}

/**
 * Formats a documentation frontmatter scalar for a `key: value` YAML line.
 */
export function formatYamlScalar(value: string): string {
	if (SIMPLE_YAML_SCALAR_RE.test(value)) {
		return value;
	}
	return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/**
 * Serializes a flat frontmatter map as `key: value` lines.
 */
export function serializeSimpleYamlMap(frontmatter: MarkdownFrontmatter): string {
	const compact = compactFrontmatter(frontmatter);
	return orderedFrontmatterKeys(compact)
		.map((key) => `${key}: ${formatYamlScalar(compact[key] ?? '')}\n`)
		.join('');
}

/**
 * Reassembles a markdown document. Omits the YAML fence when every field is empty.
 */
export function serializeMarkdownDocument(document: ParsedMarkdownDocument): string {
	const compact = compactFrontmatter(document.frontmatter);
	const body = normalizeMarkdownBody(document.body);
	if (!hasFrontmatterValues(compact)) {
		return body;
	}
	return `---\n${serializeSimpleYamlMap(compact)}---\n\n${body}`;
}

/**
 * Replaces the markdown body while preserving parsed frontmatter keys.
 */
export function applyMarkdownBodyEdit(original: string, nextBody: string): string {
	const parsed = parseMarkdownFrontmatter(original);
	return serializeMarkdownDocument({
		frontmatter: parsed.frontmatter,
		body: nextBody,
	});
}

/**
 * True when two documents have the same compact frontmatter and normalized body.
 */
export function markdownDocumentsEquivalent(left: string, right: string): boolean {
	return serializeMarkdownDocument(parseMarkdownFrontmatter(left))
		=== serializeMarkdownDocument(parseMarkdownFrontmatter(right));
}

function unquoteYamlScalar(value: string): string {
	if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
		try {
			return JSON.parse(value) as string;
		}
		catch {
			return value.slice(1, -1).replace(/\\\\/g, '\\').replace(/\\"/g, '"');
		}
	}
	if (value.length >= 2 && value.startsWith('\'') && value.endsWith('\'')) {
		return value.slice(1, -1);
	}
	return value;
}

function orderedFrontmatterKeys(frontmatter: MarkdownFrontmatter): string[] {
	const seen = new Set<string>();
	const keys: string[] = [];
	for (const field of MARKDOWN_FRONTMATTER_FIELDS) {
		if (field in frontmatter) {
			keys.push(field);
			seen.add(field);
		}
	}
	for (const key of Object.keys(frontmatter)) {
		if (!seen.has(key)) {
			keys.push(key);
		}
	}
	return keys;
}

function normalizeMarkdownBody(body: string): string {
	const normalized = body.replaceAll('\r\n', '\n').replace(/^\n+/, '');
	if (normalized.trim().length === 0) {
		return '';
	}
	return normalized.replace(/\n*$/, '\n');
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
