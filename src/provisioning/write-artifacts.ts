/**
 * Writes SCHEMA, security-role, and unmanaged-solution packing artifacts.
 */
import { cp, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { loadConnectionConfig } from './connection-config.ts';
import {
	buildDataverseSchema,
	renderSchemaMarkdown,
	renderSecurityRolesMarkdown,
} from './dataverse-schema.ts';
import {
	buildSolutionInventory,
	GITLAB_CONNECTOR_FOLDER,
	renderPublisherYaml,
	renderSolutionComponentsYaml,
	renderSolutionMarkdown,
	renderSolutionYaml,
} from './solution-pack.ts';

export interface ProvisionArtifactPaths {
	schemaPath: string;
	rolesPath: string;
	solutionPath: string;
	manifestPath: string;
}

/**
 * Writes the miniature Dataverse and unmanaged-solution plan for Typst Doc Studio.
 */
export async function writeProvisionArtifacts(repoRoot: string): Promise<ProvisionArtifactPaths> {
	const config = await loadConnectionConfig(repoRoot);
	const schema = buildDataverseSchema(config);
	const inventory = buildSolutionInventory(config);
	const deployDir = join(repoRoot, 'deploy');
	await mkdir(deployDir, { recursive: true });
	const schemaPath = join(deployDir, 'SCHEMA.md');
	const rolesPath = join(deployDir, 'SECURITY_ROLES.md');
	const solutionPath = join(deployDir, 'SOLUTION.md');
	await writeFile(schemaPath, renderSchemaMarkdown(schema));
	await writeFile(rolesPath, renderSecurityRolesMarkdown(schema));
	await writeFile(solutionPath, renderSolutionMarkdown(inventory));
	const manifestPath = await writeGeneratedSolutionFolder(repoRoot, inventory);
	return { schemaPath, rolesPath, solutionPath, manifestPath };
}

/**
 * Writes gitignored YAML metadata, connector copy, and connection-reference templates.
 */
export async function writeGeneratedSolutionFolder(
	repoRoot: string,
	inventory: ReturnType<typeof buildSolutionInventory>,
): Promise<string> {
	const generatedRoot = join(repoRoot, 'deploy', 'generated');
	const solutionRoot = join(generatedRoot, 'solution');
	const publisherDir = join(solutionRoot, 'publishers', inventory.publisher.uniqueName);
	const solutionDir = join(solutionRoot, 'solutions', inventory.solution.uniqueName);
	const connectorDest = join(solutionRoot, 'connectors', GITLAB_CONNECTOR_FOLDER);
	const referencesDir = join(solutionRoot, 'connectionreferences');
	await mkdir(publisherDir, { recursive: true });
	await mkdir(solutionDir, { recursive: true });
	await mkdir(referencesDir, { recursive: true });
	await writeFile(join(publisherDir, 'publisher.yml'), renderPublisherYaml(inventory.publisher));
	await writeFile(join(solutionDir, 'solution.yml'), renderSolutionYaml(inventory));
	await writeFile(join(solutionDir, 'solutioncomponents.yml'), renderSolutionComponentsYaml(inventory));
	await writeFile(join(solutionDir, 'rootcomponents.yml'), '');
	await writeFile(join(solutionDir, 'missingdependencies.yml'), '');
	for (const reference of inventory.connectionReferences) {
		await writeFile(
			join(referencesDir, `${reference.logicalName}.json`),
			`${JSON.stringify(reference, null, '\t')}\n`,
		);
	}
	await copyConnectorDefinition(repoRoot, connectorDest);
	const manifestPath = join(generatedRoot, 'solution-manifest.json');
	await writeFile(manifestPath, `${JSON.stringify(inventory, null, '\t')}\n`);
	return manifestPath;
}

async function copyConnectorDefinition(repoRoot: string, dest: string): Promise<void> {
	const src = join(repoRoot, 'deploy', 'connectors', GITLAB_CONNECTOR_FOLDER);
	try {
		await cp(src, dest, { recursive: true });
	}
	catch(error) {
		if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
			throw error;
		}
	}
}
