/**
 * Unmanaged solution inventory, connection-reference templates, and packing docs.
 */
import type { ConnectionConfig, GitlabInstanceConfig, PublisherConfig, SolutionConfig } from './connection-config.ts';
import {
	buildDataverseSchema,
	renderMarkdownTable,
} from './dataverse-schema.ts';

export const CODE_APP_DISPLAY_NAME = 'Typst Doc Studio';
export const STUDIO_USER_ROLE_NAME = 'Typst Doc Studio User';
export const GITLAB_CONNECTOR_FOLDER = 'gitlab-repository';
export const CONNECTION_REFERENCE_LOGICAL_NAME_MAX = 40;
const CONNECTION_REFERENCE_FINGERPRINT_LENGTH = 4;

export type SolutionComponentKind
	= | 'code-app'
		| 'custom-connector'
		| 'table'
		| 'security-role'
		| 'connection-reference';

export interface SolutionComponent {
	kind: SolutionComponentKind;
	name: string;
	notes: string;
}

export interface SolutionConnectionReference {
	logicalName: string;
	displayName: string;
	originHost: string;
	origin: string;
	embedWithAppUsers: false;
}

export interface SolutionInventory {
	unmanaged: true;
	publisher: PublisherConfig;
	solution: SolutionConfig;
	tableLogicalName: string;
	components: SolutionComponent[];
	connectionReferences: SolutionConnectionReference[];
	outOfSolution: string[];
}

/**
 * Hostname of a GitLab instance row from connections.json.
 */
export function gitlabInstanceHost(instance: GitlabInstanceConfig): string {
	const explicit = instance.host?.trim();
	if (explicit) {
		return explicit.toLowerCase();
	}
	try {
		return new URL(instance.origin).host.toLowerCase();
	}
	catch {
		return instance.origin.replace(/^https?:\/\//i, '').split('/')[0]?.toLowerCase() ?? '';
	}
}

/**
 * Builds a Dataverse-safe connection-reference logical name, using `taken` to keep slug collisions unique.
 */
export function connectionReferenceLogicalName(
	prefix: string,
	host: string,
	taken: Set<string> = new Set(),
): string {
	const slug = slugifyGitlabHost(host);
	const allocate = (extra: string): string | undefined => {
		const candidate = formatConnectionReferenceLogicalName(prefix, slug, extra);
		if (taken.has(candidate)) {
			return undefined;
		}
		taken.add(candidate);
		return candidate;
	};
	const plain = allocate('');
	if (plain) {
		return plain;
	}
	const fingerprint = gitlabHostFingerprint(host);
	const fingerprinted = allocate(`_${fingerprint}`);
	if (fingerprinted) {
		return fingerprinted;
	}
	for (let serial = 2; serial < 10_000; serial += 1) {
		const numbered = allocate(`_${fingerprint}${serial}`);
		if (numbered) {
			return numbered;
		}
	}
	throw new Error(`Unable to allocate a unique connection-reference logical name for ${host}`);
}

function slugifyGitlabHost(host: string): string {
	return host.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'host';
}

function formatConnectionReferenceLogicalName(prefix: string, slug: string, extra = ''): string {
	const base = `${prefix.toLowerCase()}_gl_`;
	const budget = CONNECTION_REFERENCE_LOGICAL_NAME_MAX - base.length - extra.length;
	const body = slug.slice(0, Math.max(1, budget));
	return `${base}${body}${extra}`.slice(0, CONNECTION_REFERENCE_LOGICAL_NAME_MAX);
}

function gitlabHostFingerprint(host: string): string {
	let hash = 2_166_136_261;
	for (const char of host.toLowerCase()) {
		hash ^= char.codePointAt(0) ?? 0;
		hash = Math.imul(hash, 16_777_619);
	}
	return (hash >>> 0)
		.toString(16)
		.padStart(CONNECTION_REFERENCE_FINGERPRINT_LENGTH, '0')
		.slice(0, CONNECTION_REFERENCE_FINGERPRINT_LENGTH);
}

/**
 * Lists unmanaged solution contents. Tokens are never embedded.
 */
export function buildSolutionInventory(config: ConnectionConfig): SolutionInventory {
	const schema = buildDataverseSchema(config);
	const takenLogicalNames = new Set<string>();
	const connectionReferences = config.gitlabInstances.map((instance) => {
		const originHost = gitlabInstanceHost(instance);
		return {
			logicalName: connectionReferenceLogicalName(
				config.publisher.prefix,
				originHost,
				takenLogicalNames,
			),
			displayName: instance.connectionName ?? instance.name,
			originHost,
			origin: instance.origin,
			embedWithAppUsers: false as const,
		};
	});
	const components: SolutionComponent[] = [
		{
			kind: 'code-app',
			name: CODE_APP_DISPLAY_NAME,
			notes: 'Push with `pnpm power:push`. Do not set POWER_APPS=1 on GitLab Pages.',
		},
		{
			kind: 'custom-connector',
			name: 'GitLab Repository',
			notes: `Import from deploy/connectors/${GITLAB_CONNECTOR_FOLDER}/. Host is a connection parameter.`,
		},
		{
			kind: 'table',
			name: schema.table.logicalName,
			notes: 'User-owned recents only. File content stays in GitLab.',
		},
		{
			kind: 'security-role',
			name: STUDIO_USER_ROLE_NAME,
			notes: 'User-level CRUD on recents. Not a GitLab role.',
		},
		...connectionReferences.map((reference) => ({
			kind: 'connection-reference' as const,
			name: reference.logicalName,
			notes: `Template for ${reference.originHost}. Users create their own PRIVATE-TOKEN connection. Do not embed a maker PAT.`,
		})),
	];
	return {
		unmanaged: true,
		publisher: config.publisher,
		solution: config.solution,
		tableLogicalName: schema.table.logicalName,
		components,
		connectionReferences,
		outOfSolution: [
			'Power Automate flows, approvals, and SLA',
			'SharePoint libraries',
			'GitHub hosted remotes (standalone fetch only)',
			'Bundled sample workspace',
			'Shared maker GitLab PAT',
		],
	};
}

/**
 * PAC commands that export the real unmanaged zip after the environment is built.
 */
export function pacExportCommands(inventory: SolutionInventory): string[] {
	const zip = `deploy/generated/${inventory.solution.uniqueName}.zip`;
	return [
		`pac solution export --name ${inventory.solution.uniqueName} --path ${zip} --managed false`,
		`pac solution unpack --zipfile ${zip} --folder deploy/generated/solution --packagetype Unmanaged`,
	];
}

/**
 * Renders the checked-in unmanaged solution packing document.
 */
export function renderSolutionMarkdown(inventory: SolutionInventory): string {
	const componentTable = renderMarkdownTable(
		['Kind', 'Name', 'Notes'],
		inventory.components.map((item) => [item.kind, item.name, item.notes]),
	);
	const referenceTable = inventory.connectionReferences.length > 0
		? renderMarkdownTable(
				['Logical name', 'Display name', 'GitLab host', 'Embed token'],
				inventory.connectionReferences.map((item) => [
					`\`${item.logicalName}\``,
					item.displayName,
					item.originHost,
					'no',
				]),
			)
		: 'No GitLab instances in `connections.json`. Copy `connections.example.json` and add one row per origin.';
	const exportBlock = pacExportCommands(inventory).join('\n');
	return `# Unmanaged solution — Typst Doc Studio

Publisher \`${inventory.publisher.uniqueName}\` (prefix \`${inventory.publisher.prefix}\`). Solution \`${inventory.solution.uniqueName}\` version \`${inventory.solution.version}\`. **Unmanaged** so a maker can still add a GitLab host.

This document is the packing recipe. A complete \`.zip\` only exists after the Code App, connector, table, and role exist in a Dataverse environment. \`pnpm provision\` writes metadata under \`deploy/generated/\` (gitignored). It does **not** invent table XML or embed tokens.

## Components

${componentTable}

## Connection references

One reference **template** per GitLab origin. Each user creates their own Power Platform connection (\`gitlabOriginHost\` + \`PRIVATE-TOKEN\`) for that host. Do **not** mark the connection as embedded / shared with app users in a way that reuses a maker token.

${referenceTable}

## Out of this solution

${inventory.outOfSolution.map((item) => `- ${item}`).join('\n')}

## After the environment exists

Create the solution in the maker portal (or \`pac solution init\`), add the components above, then:

\`\`\`bash
${exportBlock}
\`\`\`

Commit unpacked YAML from that export when you want source control of the live solution. Until then, treat \`deploy/generated/solution/\` as a metadata skeleton plus a copy of the custom connector OpenAPI.

## Import on another environment

1. Import the unmanaged zip.
2. Users create GitLab connections (one PAT per origin they use).
3. Share the Code App. Assign **${STUDIO_USER_ROLE_NAME}**.
4. Do not paste GitLab origins into Code App CSP \`connect-src\`; hosted Git I/O uses the connector proxy.
`;
}

/**
 * Minimal publisher.yml matching the PAC YAML source-control shape.
 */
export function renderPublisherYaml(publisher: PublisherConfig): string {
	return `Publisher:
  UniqueName: ${yamlScalar(publisher.uniqueName)}
  LocalizedNames:
    LocalizedName:
      '@description': ${yamlScalar(publisher.friendlyName)}
      '@languagecode': '1033'
  Descriptions:
  EMailAddress:
    '@xsi:nil': 'true'
    '@xmlns:xsi': http://www.w3.org/2001/XMLSchema-instance
  SupportingWebsiteUrl:
    '@xsi:nil': 'true'
    '@xmlns:xsi': http://www.w3.org/2001/XMLSchema-instance
  CustomizationPrefix: ${yamlScalar(publisher.prefix)}
  CustomizationOptionValuePrefix: '${publisher.optionValuePrefix}'
  Addresses:
`;
}

/**
 * Minimal solution.yml metadata. Incomplete until a tenant export.
 */
export function renderSolutionYaml(inventory: SolutionInventory): string {
	return `Solution:
  UniqueName: ${yamlScalar(inventory.solution.uniqueName)}
  LocalizedNames:
    LocalizedName:
      '@description': ${yamlScalar(inventory.solution.friendlyName)}
      '@languagecode': '1033'
  Descriptions:
    Description:
      '@description': Unmanaged Typst Doc Studio. Files stay in GitLab; Dataverse stores recents only.
      '@languagecode': '1033'
  Version: ${yamlScalar(inventory.solution.version)}
  PublisherUniqueName: ${yamlScalar(inventory.publisher.uniqueName)}
  Managed: '0'
`;
}

/**
 * solutioncomponents.yml paths that this repo can supply without a tenant export.
 */
export function renderSolutionComponentsYaml(inventory: SolutionInventory): string {
	const paths = [
		`publishers/${inventory.publisher.uniqueName}`,
		`connectors/${GITLAB_CONNECTOR_FOLDER}`,
		...inventory.connectionReferences.map((item) => `connectionreferences/${item.logicalName}`),
	];
	return `${paths.map((path) => `- Path: ${path}`).join('\n')}\n`;
}

function yamlScalar(value: string): string {
	if (/^[\w.-]+$/.test(value)) {
		return value;
	}
	return JSON.stringify(value);
}
