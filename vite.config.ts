/// <reference types="vitest/config" />
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { powerApps } from '@microsoft/power-apps-vite/plugin';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';
import vuetify from 'vite-plugin-vuetify';

const ENGINE_CHUNK_RE = /[/\\](?:blockly|@milkdown|@myriaddreamin)[/\\]/;
const powerAppsBuild = process.env.POWER_APPS === '1';
const configuredBase = process.env.VITE_BASE || '/';
const basePath = powerAppsBuild ? './' : configuredBase;

export default defineConfig({
	base: basePath.endsWith('/') ? basePath : `${basePath}/`,
	plugins: [
		vue(),
		vuetify({ autoImport: true }),
		...(powerAppsBuild ? [powerApps()] : []),
	],
	resolve: {
		alias: {
			'@': fileURLToPath(new URL('./src', import.meta.url)),
		},
	},
	worker: {
		format: 'es',
	},
	optimizeDeps: {
		exclude: [
			'@myriaddreamin/typst.ts',
			'@myriaddreamin/typst-ts-web-compiler',
			'@myriaddreamin/typst-ts-renderer',
		],
	},
	assetsInclude: ['**/*.wasm'],
	build: {
		rollupOptions: {
			output: {
				manualChunks(id) {
					if (ENGINE_CHUNK_RE.test(id)) {
						if (id.includes('blockly')) {
							return 'engine-blockly';
						}
						if (id.includes('@milkdown')) {
							return 'engine-milkdown';
						}
						return 'engine-typst';
					}
					if (id.includes('vuetify')) {
						return 'vuetify';
					}
					return undefined;
				},
			},
		},
	},
	test: {
		environment: 'jsdom',
		globals: true,
		coverage: {
			provider: 'v8',
			reporter: ['text', 'json-summary'],
			include: [
				'src/domain/**/*.ts',
				'src/adapters/github-api.ts',
				'src/adapters/gitlab-api.ts',
				'src/adapters/workspace-remote.ts',
				'src/adapters/dataverse-recents.ts',
				'src/adapters/gitlab-connector.ts',
				'src/adapters/remote-factory.ts',
				'src/config/runtime-config.ts',
				'src/config/gitlab-connector-bindings.ts',
				'src/provisioning/connection-config.ts',
				'src/provisioning/dataverse-schema.ts',
				'src/provisioning/write-artifacts.ts',
			],
			thresholds: {
				lines: 80,
				functions: 80,
				branches: 70,
				statements: 80,
			},
		},
	},
});
