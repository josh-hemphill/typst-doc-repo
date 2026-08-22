import type { TypstRuleProgram, TypstRuleStatement } from './typst-rule-program.ts';
import { validateTypstRuleProgram } from './typst-rule-program.ts';

export const TYPST_PROGRAM_BLOCK = 'typst_program';

/**
 * Thrown when a Blockly graph is still being dragged or is missing required pieces.
 */
export class IncompleteBlocklyGraphError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'IncompleteBlocklyGraphError';
	}
}

export interface BlocklyFieldMap {
	[name: string]: string | number | boolean;
}

export interface BlocklySerializedBlock {
	type: string;
	id?: string;
	x?: number;
	y?: number;
	fields?: BlocklyFieldMap;
	inputs?: Record<string, { block?: BlocklySerializedBlock }>;
	next?: { block?: BlocklySerializedBlock };
}

export interface BlocklyWorkspaceState {
	blocks?: {
		languageVersion?: number;
		blocks?: BlocklySerializedBlock[];
	};
}

const STATEMENT_BLOCK_TYPES: Record<TypstRuleStatement['kind'], string> = {
	'set-page': 'typst_set_page',
	'set-text': 'typst_set_text',
	'set-par': 'typst_set_par',
	'set-heading-numbering': 'typst_set_heading_numbering',
	'show-heading': 'typst_show_heading',
	'document-meta': 'typst_document_meta',
	'outline': 'typst_outline',
	'pagebreak': 'typst_pagebreak',
	'include-markdown': 'typst_include_markdown',
	'header-footer': 'typst_header_footer',
	'let-data': 'typst_let_data',
};

const BLOCK_TO_KIND = Object.fromEntries(
	Object.entries(STATEMENT_BLOCK_TYPES).map(([kind, type]) => [type, kind]),
) as Record<string, TypstRuleStatement['kind']>;

/**
 * Converts a Typst rule program into Blockly workspace JSON.
 */
export function programToBlockly(program: TypstRuleProgram): BlocklyWorkspaceState {
	const head = chainBlocks(program.statements.map(statementToBlock));
	return {
		blocks: {
			languageVersion: 0,
			blocks: [
				{
					type: TYPST_PROGRAM_BLOCK,
					x: 24,
					y: 24,
					inputs: head ? { STACK: { block: head } } : {},
				},
			],
		},
	};
}

/**
 * Reads a Blockly workspace JSON document back into a Typst rule program.
 */
export function programFromBlockly(state: BlocklyWorkspaceState): TypstRuleProgram {
	const roots = state.blocks?.blocks ?? [];
	const programBlock = roots.find((block) => block.type === TYPST_PROGRAM_BLOCK) ?? roots[0];
	if (!programBlock || programBlock.type !== TYPST_PROGRAM_BLOCK) {
		throw new IncompleteBlocklyGraphError('Blockly workspace is missing a Typst program block.');
	}
	const statements: TypstRuleStatement[] = [];
	let current = programBlock.inputs?.STACK?.block;
	if (!current) {
		throw new IncompleteBlocklyGraphError('Typst program stack is empty.');
	}
	while (current) {
		statements.push(blockToStatement(current));
		current = current.next?.block;
	}
	try {
		return validateTypstRuleProgram({
			version: 1,
			statements,
		});
	}
	catch(error) {
		if (isIncompleteValidationError(error)) {
			throw new IncompleteBlocklyGraphError(error instanceof Error ? error.message : String(error));
		}
		throw error;
	}
}

/**
 * True when a Blockly decode failure is an in-progress drag rather than a schema defect.
 */
export function isIncompleteBlocklyGraph(error: unknown): boolean {
	return error instanceof IncompleteBlocklyGraphError;
}

function isIncompleteValidationError(error: unknown): boolean {
	const message = error instanceof Error ? error.message : String(error);
	return /must be a string/.test(message)
		|| /must be a number/.test(message)
		|| /must be a boolean/.test(message)
		|| /must be one of/.test(message)
		|| /must be between/.test(message)
		|| /invalid data name/.test(message);
}

function chainBlocks(blocks: BlocklySerializedBlock[]): BlocklySerializedBlock | undefined {
	if (blocks.length === 0) {
		return undefined;
	}
	for (let index = 0; index < blocks.length - 1; index += 1) {
		blocks[index].next = { block: blocks[index + 1] };
	}
	return blocks[0];
}

function statementToBlock(statement: TypstRuleStatement): BlocklySerializedBlock {
	const type = STATEMENT_BLOCK_TYPES[statement.kind];
	switch (statement.kind) {
		case 'set-page':
			return { type, fields: { PAPER: statement.paper, MARGIN: statement.marginMm, NUMBERING: statement.numbering } };
		case 'set-text':
			return { type, fields: { FONT: statement.font, SIZE: statement.sizePt, LANG: statement.lang } };
		case 'set-par':
			return {
				type,
				fields: {
					JUSTIFY: statement.justify,
					LEADING: statement.leadingEm,
					INDENT: statement.firstLineIndentEm,
				},
			};
		case 'set-heading-numbering':
			return { type, fields: { NUMBERING: statement.numbering } };
		case 'show-heading':
			return { type, fields: { SIZE: statement.sizePt, WEIGHT: statement.weight } };
		case 'document-meta':
			return { type, fields: { COVER: statement.showCover } };
		case 'outline':
			return { type, fields: { TITLE: statement.title, DEPTH: statement.depth } };
		case 'pagebreak':
			return { type };
		case 'include-markdown':
			return { type };
		case 'header-footer':
			return { type, fields: { HEADER: statement.headerText, PAGE_NUM: statement.showPageNumber } };
		case 'let-data':
			return { type, fields: { NAME: statement.name, VALUE: statement.value } };
	}
}

function blockToStatement(block: BlocklySerializedBlock): TypstRuleStatement {
	const kind = BLOCK_TO_KIND[block.type];
	if (!kind) {
		throw new Error(`Unknown Blockly block type "${block.type}".`);
	}
	const fields = block.fields ?? {};
	switch (kind) {
		case 'set-page':
			return {
				kind,
				paper: readField(fields, 'PAPER') as 'us-letter',
				marginMm: Number(fields.MARGIN ?? 25),
				numbering: readField(fields, 'NUMBERING') as '1',
			};
		case 'set-text':
			return {
				kind,
				font: String(fields.FONT ?? 'Libertinus Serif'),
				sizePt: Number(fields.SIZE ?? 11),
				lang: String(fields.LANG ?? 'en'),
			};
		case 'set-par':
			return {
				kind,
				justify: Boolean(fields.JUSTIFY),
				leadingEm: Number(fields.LEADING ?? 0.65),
				firstLineIndentEm: Number(fields.INDENT ?? 0),
			};
		case 'set-heading-numbering':
			return { kind, numbering: readField(fields, 'NUMBERING') as '1.1' };
		case 'show-heading':
			return {
				kind,
				sizePt: Number(fields.SIZE ?? 16),
				weight: readField(fields, 'WEIGHT') as 'bold',
			};
		case 'document-meta':
			return { kind, showCover: Boolean(fields.COVER) };
		case 'outline':
			return {
				kind,
				title: String(fields.TITLE ?? 'Contents'),
				depth: Number(fields.DEPTH ?? 3),
			};
		case 'pagebreak':
			return { kind };
		case 'include-markdown':
			return { kind };
		case 'header-footer':
			return {
				kind,
				headerText: String(fields.HEADER ?? ''),
				showPageNumber: Boolean(fields.PAGE_NUM),
			};
		case 'let-data':
			return {
				kind,
				name: String(fields.NAME ?? 'value'),
				value: String(fields.VALUE ?? ''),
			};
	}
}

function readField(fields: BlocklyFieldMap, name: string): string {
	const value = fields[name];
	return value === undefined ? '' : String(value);
}
