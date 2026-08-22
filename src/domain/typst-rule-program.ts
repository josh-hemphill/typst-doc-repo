export const TYPST_RULE_PROGRAM_VERSION = 1 as const;

export type PaperSize = 'us-letter' | 'a4' | 'us-legal';
export type PageNumbering = '1' | 'i' | 'none';
export type HeadingNumbering = '1.1' | '1.' | 'none';
export type FontWeight = 'regular' | 'bold';

export type TypstRuleStatement
	= | {
		kind: 'set-page';
		paper: PaperSize;
		marginMm: number;
		numbering: PageNumbering;
	}
	| {
		kind: 'set-text';
		font: string;
		sizePt: number;
		lang: string;
	}
	| {
		kind: 'set-par';
		justify: boolean;
		leadingEm: number;
		firstLineIndentEm: number;
	}
	| {
		kind: 'set-heading-numbering';
		numbering: HeadingNumbering;
	}
	| {
		kind: 'show-heading';
		sizePt: number;
		weight: FontWeight;
	}
	| {
		kind: 'document-meta';
		showCover: boolean;
	}
	| {
		kind: 'outline';
		title: string;
		depth: number;
	}
	| {
		kind: 'pagebreak';
	}
	| {
		kind: 'include-markdown';
	}
	| {
		kind: 'header-footer';
		headerText: string;
		showPageNumber: boolean;
	}
	| {
		kind: 'let-data';
		name: string;
		value: string;
	};

export interface TypstRuleProgram {
	version: typeof TYPST_RULE_PROGRAM_VERSION;
	statements: TypstRuleStatement[];
}

export interface TypstRuleProgramState {
	program: TypstRuleProgram | null;
	error: string | null;
	usedDefault: boolean;
}

export const EMPTY_TYPST_RULES_MESSAGE = 'No rules file yet; using defaults until you Save.';
export const INVALID_TYPST_RULES_SAVE_MESSAGE
	= 'Typst rules are invalid. Fix the JSON or reset to the default program before Save.';

const IDENTIFIER_RE = /^[A-Z_][\w-]*$/i;

/**
 * Returns the default publish-rules program shipped with the sample workspace.
 */
export function createDefaultTypstRuleProgram(): TypstRuleProgram {
	return {
		version: TYPST_RULE_PROGRAM_VERSION,
		statements: [
			{
				kind: 'set-page',
				paper: 'us-letter',
				marginMm: 25,
				numbering: '1',
			},
			{
				kind: 'set-text',
				font: 'Libertinus Serif',
				sizePt: 11,
				lang: 'en',
			},
			{
				kind: 'set-par',
				justify: true,
				leadingEm: 0.65,
				firstLineIndentEm: 0,
			},
			{
				kind: 'set-heading-numbering',
				numbering: '1.1',
			},
			{
				kind: 'document-meta',
				showCover: true,
			},
			{
				kind: 'outline',
				title: 'Contents',
				depth: 3,
			},
			{
				kind: 'pagebreak',
			},
			{
				kind: 'include-markdown',
			},
		],
	};
}

/**
 * Resolves committed rules JSON without silently replacing parse errors.
 */
export function resolveTypstRuleProgram(raw: string | undefined): TypstRuleProgramState {
	if (raw === undefined || raw.trim().length === 0) {
		return {
			program: createDefaultTypstRuleProgram(),
			error: null,
			usedDefault: true,
		};
	}
	try {
		return {
			program: parseTypstRuleProgram(raw),
			error: null,
			usedDefault: false,
		};
	}
	catch(error) {
		return {
			program: null,
			error: error instanceof Error ? error.message : String(error),
			usedDefault: false,
		};
	}
}

/**
 * Parses a committed Blockly IR document.
 */
export function parseTypstRuleProgram(raw: string): TypstRuleProgram {
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw) as unknown;
	}
	catch {
		throw new Error('Typst rules JSON is not valid JSON.');
	}
	return validateTypstRuleProgram(parsed);
}

/**
 * Validates a decoded Typst rule program.
 */
export function validateTypstRuleProgram(value: unknown): TypstRuleProgram {
	if (value === null || typeof value !== 'object') {
		throw new Error('Typst rules document must be an object.');
	}
	const record = value as Record<string, unknown>;
	if (record.version !== TYPST_RULE_PROGRAM_VERSION) {
		throw new Error(`Unsupported Typst rules version: ${String(record.version)}`);
	}
	if (!Array.isArray(record.statements)) {
		throw new TypeError('Typst rules document is missing statements.');
	}
	return {
		version: TYPST_RULE_PROGRAM_VERSION,
		statements: record.statements.map((statement, index) => parseStatement(statement, index)),
	};
}

function parseStatement(value: unknown, index: number): TypstRuleStatement {
	if (value === null || typeof value !== 'object') {
		throw new Error(`Typst rule statement ${index} must be an object.`);
	}
	const record = value as Record<string, unknown>;
	const kind = record.kind;
	switch (kind) {
		case 'set-page':
			return {
				kind,
				paper: readEnum(record, 'paper', ['us-letter', 'a4', 'us-legal'] as const, index),
				marginMm: readNumber(record, 'marginMm', index, 0, 80),
				numbering: readEnum(record, 'numbering', ['1', 'i', 'none'] as const, index),
			};
		case 'set-text':
			return {
				kind,
				font: readString(record, 'font', index),
				sizePt: readNumber(record, 'sizePt', index, 6, 36),
				lang: readString(record, 'lang', index),
			};
		case 'set-par':
			return {
				kind,
				justify: readBoolean(record, 'justify', index),
				leadingEm: readNumber(record, 'leadingEm', index, 0.3, 2),
				firstLineIndentEm: readNumber(record, 'firstLineIndentEm', index, 0, 4),
			};
		case 'set-heading-numbering':
			return {
				kind,
				numbering: readEnum(record, 'numbering', ['1.1', '1.', 'none'] as const, index),
			};
		case 'show-heading':
			return {
				kind,
				sizePt: readNumber(record, 'sizePt', index, 8, 48),
				weight: readEnum(record, 'weight', ['regular', 'bold'] as const, index),
			};
		case 'document-meta':
			return {
				kind,
				showCover: readBoolean(record, 'showCover', index),
			};
		case 'outline':
			return {
				kind,
				title: readString(record, 'title', index),
				depth: Math.round(readNumber(record, 'depth', index, 1, 6)),
			};
		case 'pagebreak':
			return { kind };
		case 'include-markdown':
			return { kind };
		case 'header-footer':
			return {
				kind,
				headerText: readString(record, 'headerText', index),
				showPageNumber: readBoolean(record, 'showPageNumber', index),
			};
		case 'let-data': {
			const name = readString(record, 'name', index);
			if (!IDENTIFIER_RE.test(name)) {
				throw new Error(`Typst rule statement ${index} has an invalid data name.`);
			}
			return {
				kind,
				name,
				value: readString(record, 'value', index),
			};
		}
		default:
			throw new Error(`Typst rule statement ${index} has unknown kind "${String(kind)}".`);
	}
}

function readString(record: Record<string, unknown>, key: string, index: number): string {
	const value = record[key];
	if (typeof value !== 'string') {
		throw new TypeError(`Typst rule statement ${index} field "${key}" must be a string.`);
	}
	return value;
}

function readBoolean(record: Record<string, unknown>, key: string, index: number): boolean {
	const value = record[key];
	if (typeof value !== 'boolean') {
		throw new TypeError(`Typst rule statement ${index} field "${key}" must be a boolean.`);
	}
	return value;
}

function readNumber(
	record: Record<string, unknown>,
	key: string,
	index: number,
	min: number,
	max: number,
): number {
	const value = record[key];
	if (typeof value !== 'number' || !Number.isFinite(value)) {
		throw new TypeError(`Typst rule statement ${index} field "${key}" must be a number.`);
	}
	if (value < min || value > max) {
		throw new Error(`Typst rule statement ${index} field "${key}" must be between ${min} and ${max}.`);
	}
	return value;
}

function readEnum<T extends string>(
	record: Record<string, unknown>,
	key: string,
	allowed: readonly T[],
	index: number,
): T {
	const value = record[key];
	if (typeof value !== 'string' || !allowed.includes(value as T)) {
		throw new Error(`Typst rule statement ${index} field "${key}" must be one of: ${allowed.join(', ')}.`);
	}
	return value as T;
}
