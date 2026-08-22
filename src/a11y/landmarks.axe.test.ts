/**
 * Landmark / skip-link axe smoke for studio chrome.
 */
import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';

afterEach(() => {
	document.body.innerHTML = '';
});

async function expectNoSeriousViolations(html: string, title = 'Typst Doc Studio'): Promise<void> {
	document.documentElement.lang = 'en';
	document.title = title;
	document.body.innerHTML = html;
	const results = await axe.run(document, {
		runOnly: {
			type: 'tag',
			values: ['wcag2a', 'wcag2aa'],
		},
	});
	const serious = results.violations.filter(
		(violation) => violation.impact === 'critical' || violation.impact === 'serious',
	);
	if (serious.length > 0) {
		expect(serious.map((item) => item.id)).toEqual([]);
	}
}

describe('a11y smoke landmarks', () => {
	it('covers workspace shell with skip link and file nav', async() => {
		await expectNoSeriousViolations(`
			<a href="#main-content">Skip to content</a>
			<nav aria-label="Workspace files">
				<button type="button">docs/getting-started.md</button>
				<button type="button">typst/rules.blocks.json</button>
			</nav>
			<main id="main-content" tabindex="-1">
				<h1>Getting started</h1>
				<section aria-label="Markdown editor">
					<textarea aria-label="Markdown source"># Hello</textarea>
				</section>
				<section aria-label="Typst preview">
					<p>Typst WASM is loading in the background.</p>
				</section>
			</main>
		`);
	});
});
