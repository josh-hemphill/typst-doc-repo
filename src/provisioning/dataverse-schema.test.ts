import type { ConnectionConfig } from './connection-config.ts';
import { describe, expect, it } from 'vitest';
import {
	buildDataverseSchema,
	PROVIDER_CHOICE_GITHUB,
	PROVIDER_CHOICE_GITLAB,
	renderSchemaMarkdown,
	renderSecurityRolesMarkdown,
} from './dataverse-schema.ts';

const config: ConnectionConfig = {
	publisher: {
		uniqueName: 'typstdocstudio',
		friendlyName: 'Typst Doc Studio',
		prefix: 'tds',
		optionValuePrefix: 72_710,
	},
	solution: {
		uniqueName: 'TypstDocStudio',
		friendlyName: 'Typst Doc Studio',
		version: '1.0.0.0',
	},
	dataverse: { logicalNamePrefix: 'tds' },
	gitlabInstances: [],
};

describe('buildDataverseSchema', () => {
	it('emits one user-owned recents table with prefixed columns', () => {
		const schema = buildDataverseSchema(config);
		expect(schema.table.logicalName).toBe('tds_workspacerecent');
		expect(schema.table.ownership).toBe('UserOwned');
		expect(schema.table.columns.map((column) => column.logicalName)).toContain('tds_sourcekey');
		expect(schema.table.choices[0]?.options).toEqual([
			{ value: 727_100_000 + PROVIDER_CHOICE_GITHUB, label: 'GitHub' },
			{ value: 727_100_000 + PROVIDER_CHOICE_GITLAB, label: 'GitLab' },
		]);
	});

	it('renders schema and role markdown', () => {
		const schema = buildDataverseSchema(config);
		expect(renderSchemaMarkdown(schema)).toContain('tds_workspacerecent');
		expect(renderSchemaMarkdown(schema)).toContain('| Logical name       | Display name   | Type     | Required | Max length |');
		expect(renderSecurityRolesMarkdown(schema)).toContain('Typst Doc Studio User');
	});
});
