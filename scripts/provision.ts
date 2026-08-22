/**
 * Writes the miniature Dataverse plan for Typst Doc Studio.
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeProvisionArtifacts } from '../src/provisioning/write-artifacts.ts';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const paths = await writeProvisionArtifacts(repoRoot);
console.log(`Wrote ${paths.schemaPath}`);
console.log(`Wrote ${paths.rolesPath}`);
console.log(`Wrote ${paths.solutionPath}`);
console.log(`Wrote ${paths.manifestPath}`);
