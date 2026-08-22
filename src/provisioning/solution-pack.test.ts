import { describe, expect, it } from 'vitest';
import { DEFAULT_CONNECTION_CONFIG } from './connection-config.ts';
import {
	buildSolutionInventory,
	connectionReferenceLogicalName,
	gitlabInstanceHost,
	pacExportCommands,
	renderPublisherYaml,
	renderSolutionComponentsYaml,
	renderSolutionMarkdown,
	renderSolutionYaml,
} from './solution-pack.ts';

const config = {
	...DEFAULT_CONNECTION_CONFIG,
	gitlabInstances: [
		{
			name: 'gitlab.com',
			origin: 'https://gitlab.com',
			host: 'gitlab.com',
			connectionName: 'GitLab.com',
		},
		{
			name: 'work',
			origin: 'https://gitlab.example.com',
			connectionName: 'GitLab work',
		},
	],
};

describe('solution pack inventory', () => {
	it('builds one connection-reference template per GitLab origin without embedding tokens', () => {
		expect(gitlabInstanceHost({ name: 'bare', origin: 'not a url' })).toBe('not a url');
		expect(connectionReferenceLogicalName('tds', 'a'.repeat(80)).length).toBeLessThanOrEqual(40);
		const inventory = buildSolutionInventory(config);
		expect(inventory.unmanaged).toBe(true);
		expect(inventory.tableLogicalName).toBe('tds_workspacerecent');
		expect(inventory.connectionReferences).toEqual([
			{
				logicalName: 'tds_gl_gitlab_com',
				displayName: 'GitLab.com',
				originHost: 'gitlab.com',
				origin: 'https://gitlab.com',
				embedWithAppUsers: false,
			},
			{
				logicalName: 'tds_gl_gitlab_example_com',
				displayName: 'GitLab work',
				originHost: 'gitlab.example.com',
				origin: 'https://gitlab.example.com',
				embedWithAppUsers: false,
			},
		]);
		expect(inventory.components.map((item) => item.kind)).toContain('code-app');
		expect(inventory.outOfSolution.join(' ')).toMatch(/maker GitLab PAT/i);
		expect(pacExportCommands(inventory)[0]).toContain('--managed false');
	});

	it('renders packing markdown and YAML metadata without secrets', () => {
		const inventory = buildSolutionInventory(config);
		const markdown = renderSolutionMarkdown(inventory);
		expect(markdown).toContain('tds_gl_gitlab_com');
		expect(markdown).toContain('Embed token');
		expect(markdown).not.toContain('glpat-');
		expect(renderPublisherYaml({
			...inventory.publisher,
			friendlyName: 'Typst: Doc Studio',
		})).toContain('"Typst: Doc Studio"');
		expect(renderSolutionYaml(inventory)).toContain('Managed: \'0\'');
		expect(renderSolutionComponentsYaml(inventory)).toContain('connectors/gitlab-repository');
		expect(renderSolutionComponentsYaml(inventory)).toContain('connectionreferences/tds_gl_gitlab_example_com');
	});
});
