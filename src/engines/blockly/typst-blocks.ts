import type { TypstRuleStatement } from '@/domain/typst-rule-program.ts';

interface JsonBlockDefinition {
	type: string;
	message0: string;
	args0?: unknown[];
	previousStatement?: null;
	nextStatement?: null;
	colour: number;
	tooltip: string;
}

const STATEMENT_DEFS: JsonBlockDefinition[] = [
	{
		type: 'typst_set_page',
		message0: 'page %1 margin %2 mm numbering %3',
		args0: [
			{
				type: 'field_dropdown',
				name: 'PAPER',
				options: [['US Letter', 'us-letter'], ['A4', 'a4'], ['US Legal', 'us-legal']],
			},
			{ type: 'field_number', name: 'MARGIN', value: 25, min: 0, max: 80 },
			{
				type: 'field_dropdown',
				name: 'NUMBERING',
				options: [['1, 2, 3', '1'], ['i, ii, iii', 'i'], ['none', 'none']],
			},
		],
		previousStatement: null,
		nextStatement: null,
		colour: 210,
		tooltip: 'Typst #set page(...)',
	},
	{
		type: 'typst_set_text',
		message0: 'text font %1 size %2 pt language %3',
		args0: [
			{ type: 'field_input', name: 'FONT', text: 'Libertinus Serif' },
			{ type: 'field_number', name: 'SIZE', value: 11, min: 6, max: 36 },
			{ type: 'field_input', name: 'LANG', text: 'en' },
		],
		previousStatement: null,
		nextStatement: null,
		colour: 200,
		tooltip: 'Typst #set text(...)',
	},
	{
		type: 'typst_set_par',
		message0: 'paragraph justify %1 leading %2 em indent %3 em',
		args0: [
			{ type: 'field_checkbox', name: 'JUSTIFY', checked: true },
			{ type: 'field_number', name: 'LEADING', value: 0.65, min: 0.3, max: 2 },
			{ type: 'field_number', name: 'INDENT', value: 0, min: 0, max: 4 },
		],
		previousStatement: null,
		nextStatement: null,
		colour: 190,
		tooltip: 'Typst #set par(...)',
	},
	{
		type: 'typst_set_heading_numbering',
		message0: 'heading numbering %1',
		args0: [
			{
				type: 'field_dropdown',
				name: 'NUMBERING',
				options: [['1.1', '1.1'], ['1.', '1.'], ['none', 'none']],
			},
		],
		previousStatement: null,
		nextStatement: null,
		colour: 180,
		tooltip: 'Typst #set heading(numbering: ...)',
	},
	{
		type: 'typst_show_heading',
		message0: 'style headings size %1 pt weight %2',
		args0: [
			{ type: 'field_number', name: 'SIZE', value: 16, min: 8, max: 48 },
			{
				type: 'field_dropdown',
				name: 'WEIGHT',
				options: [['bold', 'bold'], ['regular', 'regular']],
			},
		],
		previousStatement: null,
		nextStatement: null,
		colour: 170,
		tooltip: 'Typst #show heading: set text(...)',
	},
	{
		type: 'typst_document_meta',
		message0: 'cover from markdown frontmatter %1',
		args0: [
			{ type: 'field_checkbox', name: 'COVER', checked: true },
		],
		previousStatement: null,
		nextStatement: null,
		colour: 160,
		tooltip: 'Render title/author/date from Markdown frontmatter',
	},
	{
		type: 'typst_outline',
		message0: 'table of contents %1 depth %2',
		args0: [
			{ type: 'field_input', name: 'TITLE', text: 'Contents' },
			{ type: 'field_number', name: 'DEPTH', value: 3, min: 1, max: 6 },
		],
		previousStatement: null,
		nextStatement: null,
		colour: 150,
		tooltip: 'Typst #outline(...)',
	},
	{
		type: 'typst_pagebreak',
		message0: 'page break',
		previousStatement: null,
		nextStatement: null,
		colour: 140,
		tooltip: 'Typst #pagebreak()',
	},
	{
		type: 'typst_include_markdown',
		message0: 'include current Markdown body',
		previousStatement: null,
		nextStatement: null,
		colour: 20,
		tooltip: 'Insert the converted Markdown document here',
	},
	{
		type: 'typst_header_footer',
		message0: 'header %1 show page number %2',
		args0: [
			{ type: 'field_input', name: 'HEADER', text: '' },
			{ type: 'field_checkbox', name: 'PAGE_NUM', checked: true },
		],
		previousStatement: null,
		nextStatement: null,
		colour: 130,
		tooltip: 'Running header and page number footer',
	},
	{
		type: 'typst_let_data',
		message0: 'extra data %1 = %2',
		args0: [
			{ type: 'field_input', name: 'NAME', text: 'classification' },
			{ type: 'field_input', name: 'VALUE', text: 'Internal' },
		],
		previousStatement: null,
		nextStatement: null,
		colour: 120,
		tooltip: 'Typst #let name = "value"',
	},
];

export const TYPST_BLOCK_DEFINITIONS = [
	{
		type: 'typst_program',
		message0: 'Typst publish rules %1 %2',
		args0: [
			{ type: 'input_dummy' },
			{ type: 'input_statement', name: 'STACK' },
		],
		colour: 220,
		tooltip: 'Root of the generated Typst rules file',
	},
	...STATEMENT_DEFS,
];

export const TYPST_BLOCKLY_TOOLBOX = {
	kind: 'categoryToolbox',
	contents: [
		{
			kind: 'category',
			name: 'Page',
			contents: [
				{ kind: 'block', type: 'typst_set_page' },
				{ kind: 'block', type: 'typst_header_footer' },
				{ kind: 'block', type: 'typst_pagebreak' },
			],
		},
		{
			kind: 'category',
			name: 'Text',
			contents: [
				{ kind: 'block', type: 'typst_set_text' },
				{ kind: 'block', type: 'typst_set_par' },
				{ kind: 'block', type: 'typst_set_heading_numbering' },
				{ kind: 'block', type: 'typst_show_heading' },
			],
		},
		{
			kind: 'category',
			name: 'Document',
			contents: [
				{ kind: 'block', type: 'typst_document_meta' },
				{ kind: 'block', type: 'typst_outline' },
				{ kind: 'block', type: 'typst_include_markdown' },
				{ kind: 'block', type: 'typst_let_data' },
			],
		},
	],
};

export const TYPST_STATEMENT_KINDS = STATEMENT_DEFS.map((definition) => definition.type);

export type { TypstRuleStatement };
