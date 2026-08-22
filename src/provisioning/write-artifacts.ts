/**
 * Writes SCHEMA and security-role markdown under deploy/.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { loadConnectionConfig } from './connection-config.ts';
import {
	buildDataverseSchema,
	renderSchemaMarkdown,
	renderSecurityRolesMarkdown,
} from './dataverse-schema.ts';

/**
 * Writes the miniature Dataverse plan for Typst Doc Studio.
 */
export async function writeProvisionArtifacts(repoRoot: string): Promise<{ schemaPath: string; rolesPath: string }> {
	const config = await loadConnectionConfig(repoRoot);
	const schema = buildDataverseSchema(config);
	const deployDir = join(repoRoot, 'deploy');
	await mkdir(deployDir, { recursive: true });
	const schemaPath = join(deployDir, 'SCHEMA.md');
	const rolesPath = join(deployDir, 'SECURITY_ROLES.md');
	await writeFile(schemaPath, renderSchemaMarkdown(schema));
	await writeFile(rolesPath, renderSecurityRolesMarkdown(schema));
	return { schemaPath, rolesPath };
}
