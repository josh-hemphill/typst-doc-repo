// @ts-check
import antfu from '@antfu/eslint-config';

export default antfu(
	{
		formatters: true,
		pnpm: false,
		typescript: {
			tsconfigPath: 'tsconfig.json',
		},
		vue: {
			a11y: true,
			overrides: {
				'vue/max-attributes-per-line': [
					'warn',
					{
						singleline: 3,
						multiline: 1,
					},
				],
				'vue-a11y/form-control-has-label': 'warn',
				'vue-a11y/click-events-have-key-events': 'warn',
				'vue-a11y/no-static-element-interactions': 'warn',
				'vue-a11y/label-has-for': 'warn',
				'vue-a11y/alt-text': 'warn',
				'vue-a11y/anchor-has-content': 'warn',
				'vue-a11y/heading-has-content': 'warn',
				'vue-a11y/iframe-has-title': 'warn',
				'vue-a11y/media-has-caption': 'warn',
				'vue-a11y/mouse-events-have-key-events': 'warn',
				'vue-a11y/no-autofocus': 'warn',
				'vue-a11y/tabindex-no-positive': 'warn',
			},
		},
		stylistic: {
			semi: true,
			indent: 'tab',
			quotes: 'single',
			overrides: {
				'style/quotes': [
					'warn',
					'single',
					{
						avoidEscape: true,
						allowTemplateLiterals: 'always',
					},
				],
				'style/comma-dangle': ['warn', 'always-multiline'],
				'style/semi': [
					'warn',
					'always',
					{
						omitLastInOneLineBlock: true,
					},
				],
				'style/no-tabs': [
					'warn',
					{
						allowIndentationTabs: true,
					},
				],
				'style/space-before-function-paren': ['warn', 'never'],
				'style/linebreak-style': ['warn', 'unix'],
				'style/arrow-parens': ['warn', 'always'],
				'vue/html-indent': ['warn', 'tab'],
				'vue/array-bracket-newline': ['warn', 'consistent'],
				'vue/block-tag-newline': [
					'warn',
					{
						singleline: 'always',
						multiline: 'always',
					},
				],
				'vue/comma-dangle': ['warn', 'always-multiline'],
			},
		},
	},
	{
		ignores: [
			'dist/**',
			'coverage/**',
			'.cursor/**',
			'.playwright-mcp/**',
			'workspace/**',
			'public/typst-packages/**',
			'src/generated/**',
			'docs/studio-hardening-plan.md',
		],
	},
	{
		files: ['**/*.{ts,tsx,vue}'],
		rules: {
			'no-console': 'warn',
			'no-debugger': 'warn',
			'eqeqeq': 'warn',
			'no-unneeded-ternary': 'warn',
			'ts/ban-ts-comment': 'warn',
			'import/no-named-default': 'off',
			'antfu/no-top-level-await': 'off',
			'ts/no-unsafe-assignment': 'off',
			'ts/no-unsafe-member-access': 'off',
			'ts/no-unsafe-return': 'off',
			'ts/no-unsafe-argument': 'off',
			'ts/no-unsafe-call': 'off',
			'ts/explicit-function-return-type': 'off',
			'ts/strict-boolean-expressions': 'off',
			'ts/switch-exhaustiveness-check': 'off',
		},
	},
	{
		files: ['scripts/**/*.{ts,mjs}', 'src/provisioning/**/*.ts', 'src/engines/typst/typst.worker.ts'],
		rules: {
			'no-console': 'off',
			'node/prefer-global/process': 'off',
			'node/prefer-global/buffer': 'off',
		},
	},
);
