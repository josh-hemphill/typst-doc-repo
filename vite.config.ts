/// <reference types="vitest/config" />
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { powerApps } from '@microsoft/power-apps-vite/plugin';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';
import vuetify from 'vite-plugin-vuetify';
import { engineChunkName } from './src/config/engine-chunks.ts';

const powerAppsBuild = process.env.POWER_APPS === '1';
const collapseEngines = process.env.POWER_APPS_COLLAPSE_ENGINES === '1';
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
					return engineChunkName(id, collapseEngines);
				},
			},
		},
	},
	test: {
		environment: 'jsdom',
		globals: true,
		css: true,
		server: {
			deps: {
				inline: ['vuetify'],
			},
		},
		coverage: {
			provider: 'v8',
			reporter: ['text', 'json-summary'],
			include: [
				'src/domain/**/*.ts',
				'src/engines/typst/memory-package-registry.ts',
				'src/adapters/github-api.ts',
				'src/adapters/gitlab-api.ts',
				'src/adapters/http.ts',
				'src/adapters/workspace-remote.ts',
				'src/adapters/dataverse-recents.ts',
				'src/adapters/gitlab-connector.ts',
				'src/adapters/remote-factory.ts',
				'src/composables/use-confirm-dialog.ts',
				'src/config/runtime-config.ts',
				'src/config/gitlab-connector-bindings.ts',
				'src/config/engine-chunks.ts',
				'src/provisioning/connection-config.ts',
				'src/provisioning/dataverse-schema.ts',
				'src/provisioning/write-artifacts.ts',
				'src/provisioning/solution-pack.ts',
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
