/**
 * Builds the Dataverse schema for workspace recents.
 */
import type { ConnectionConfig } from './connection-config.ts';

export const WORKSPACE_RECENT_TABLE = 'workspacerecent';
export const WORKSPACE_RECENT_ENTITY_SET = 'workspacerecents';
export const PROVIDER_CHOICE_GITHUB = 0;
export const PROVIDER_CHOICE_GITLAB = 1;

export interface SchemaColumn {
	schemaName: string;
	logicalName: string;
	displayName: string;
	type: 'String' | 'Choice' | 'DateTime';
	required: boolean;
	maxLength?: number;
}

export interface DataverseSchema {
	prefix: string;
	optionValuePrefix: number;
	table: {
		schemaName: string;
		logicalName: string;
		entitySetName: string;
		displayName: string;
		ownership: 'UserOwned';
		primaryName: string;
		columns: SchemaColumn[];
		choices: {
			logicalName: string;
			displayName: string;
			options: { value: number; label: string }[];
		}[];
	};
}

function column(
	prefix: string,
	name: string,
	displayName: string,
	type: SchemaColumn['type'],
	required: boolean,
	maxLength?: number,
): SchemaColumn {
	return {
		schemaName: `${prefix}_${name}`,
		logicalName: `${prefix}_${name}`,
		displayName,
		type,
		required,
		...(maxLength ? { maxLength } : {}),
	};
}

/**
 * Builds the single user-owned recents table for a publisher prefix.
 */
export function buildDataverseSchema(config: ConnectionConfig): DataverseSchema {
	const prefix = config.publisher.prefix;
	const optionBase = config.publisher.optionValuePrefix * 10_000;
	return {
		prefix,
		optionValuePrefix: config.publisher.optionValuePrefix,
		table: {
			schemaName: `${prefix}_${WORKSPACE_RECENT_TABLE}`,
			logicalName: `${prefix}_${WORKSPACE_RECENT_TABLE}`,
			entitySetName: `${prefix}_${WORKSPACE_RECENT_ENTITY_SET}`,
			displayName: 'Workspace Recent',
			ownership: 'UserOwned',
			primaryName: `${prefix}_name`,
			columns: [
				column(prefix, 'name', 'Name', 'String', true, 200),
				column(prefix, 'sourcekey', 'Source Key', 'String', true, 500),
				column(prefix, 'provider', 'Provider', 'Choice', true),
				column(prefix, 'origin', 'Origin', 'String', false, 200),
				column(prefix, 'projectpath', 'Project Path', 'String', true, 400),
				column(prefix, 'branch', 'Branch', 'String', true, 200),
				column(prefix, 'rootpath', 'Root Path', 'String', false, 400),
				column(prefix, 'lastfilepath', 'Last File Path', 'String', false, 500),
				column(prefix, 'lastopenedon', 'Last Opened On', 'DateTime', true),
			],
			choices: [{
				logicalName: `${prefix}_provider`,
				displayName: 'Provider',
				options: [
					{ value: optionBase + PROVIDER_CHOICE_GITHUB, label: 'GitHub' },
					{ value: optionBase + PROVIDER_CHOICE_GITLAB, label: 'GitLab' },
				],
			}],
		},
	};
}

/**
 * Renders a GitHub-flavored markdown table with prettier-compatible padding.
 */
export function renderMarkdownTable(headers: string[], rows: string[][]): string {
	const widths = headers.map((header, column) => Math.max(
		header.length,
		...rows.map((row) => (row[column] ?? '').length),
	));
	const formatRow = (cells: string[]): string =>
		`| ${cells.map((cell, column) => cell.padEnd(widths[column] ?? 0)).join(' | ')} |`;
	const divider = `| ${widths.map((width) => '-'.repeat(width)).join(' | ')} |`;
	return [formatRow(headers), divider, ...rows.map((row) => formatRow(row))].join('\n');
}

/**
 * Renders the checked-in Dataverse schema document.
 */
export function renderSchemaMarkdown(schema: DataverseSchema): string {
	const cols = schema.table.columns.map((item) => [
		`\`${item.logicalName}\``,
		item.displayName,
		item.type,
		item.required ? 'yes' : 'no',
		item.maxLength ? String(item.maxLength) : '—',
	]);
	const providerChoice = schema.table.choices[0];
	const options = (providerChoice?.options ?? []).map((option) => [
		String(option.value),
		option.label,
	]);
	const columnTable = renderMarkdownTable(
		['Logical name', 'Display name', 'Type', 'Required', 'Max length'],
		cols,
	);
	const providerTable = renderMarkdownTable(['Value', 'Label'], options);
	return `# Dataverse schema

Publisher prefix \`${schema.prefix}\`. One user-owned table for “repos I have worked with”.

## ${schema.table.displayName} (\`${schema.table.logicalName}\`)

Ownership: ${schema.table.ownership}. Primary name: \`${schema.table.primaryName}\`. Entity set: \`${schema.table.entitySetName}\`.

${columnTable}

### Provider choice (\`${providerChoice?.logicalName ?? `${schema.prefix}_provider`}\`)

Values are \`optionValuePrefix * 10_000 + local\`. Prefix \`${schema.optionValuePrefix}\`.

${providerTable}

## Out of this schema

No SharePoint lists, approval queues, SLA columns, or extra personas. File content stays in GitLab. Dirty drafts stay in the browser \`localStorage\` cache.
`;
}

/**
 * Renders the single Typst Doc Studio User role.
 */
export function renderSecurityRolesMarkdown(schema: DataverseSchema): string {
	const roleTable = renderMarkdownTable(
		['Privilege', schema.table.displayName],
		[
			['Create', 'User'],
			['Read', 'User'],
			['Write', 'User'],
			['Delete', 'User'],
			['Append / Append To', 'User'],
			['Assign / Share', 'none'],
		],
	);
	return `# Security roles

One role: **Typst Doc Studio User**.

${roleTable}

Assign the role to makers who should open the Code App. Recents rows are user-owned, so User A never sees User B’s list. GitLab ACLs still decide which repos can be saved.
`;
}
