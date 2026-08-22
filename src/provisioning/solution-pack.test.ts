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

	it('keeps distinct logical names when hosts slug or truncate to the same token', () => {
		const colliding = {
			...DEFAULT_CONNECTION_CONFIG,
			gitlabInstances: [
				{
					name: 'dot',
					origin: 'https://gitlab.com',
					host: 'gitlab.com',
					connectionName: 'GitLab dot',
				},
				{
					name: 'dash',
					origin: 'https://gitlab-com',
					host: 'gitlab-com',
					connectionName: 'GitLab dash',
				},
				{
					name: 'long-a',
					origin: `https://${'x'.repeat(80)}.example.com`,
					connectionName: 'Long A',
				},
				{
					name: 'long-b',
					origin: `https://${'x'.repeat(80)}.example.net`,
					connectionName: 'Long B',
				},
			],
		};
		const inventory = buildSolutionInventory(colliding);
		const names = inventory.connectionReferences.map((item) => item.logicalName);
		expect(names[0]).toBe('tds_gl_gitlab_com');
		expect(new Set(names).size).toBe(4);
		expect(names.every((name) => name.length <= 40)).toBe(true);
		expect(inventory.connectionReferences.map((item) => item.originHost)).toEqual([
			'gitlab.com',
			'gitlab-com',
			`${'x'.repeat(80)}.example.com`,
			`${'x'.repeat(80)}.example.net`,
		]);
		const taken = new Set<string>();
		const first = connectionReferenceLogicalName('tds', 'gitlab.com', taken);
		const second = connectionReferenceLogicalName('tds', 'gitlab-com', taken);
		expect(first).toBe('tds_gl_gitlab_com');
		expect(second).not.toBe(first);
		expect(second).toMatch(/^tds_gl_gitlab_com_[0-9a-f]{4}$/);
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
