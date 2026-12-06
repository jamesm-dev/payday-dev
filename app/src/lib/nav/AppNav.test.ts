import { describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';

// The page being shown: Goals, one of the sections behind More.
vi.mock('$app/state', () => ({ page: { url: new URL('https://payday.test/goals/2') } }));

import AppNav, { LINKS, MAX_TABS, type NavLink } from './AppNav.svelte';

/** The app's own sections, then `extra` more, as Goals and Analytics will be. */
function links(extra: number): NavLink[] {
	const more = ['Goals', 'Analytics', 'Reports'].slice(0, extra).map((label) => ({
		href: `/${label.toLowerCase()}`,
		label,
		icon: 'M4 4h16v16H4z'
	}));
	return [...LINKS, ...more];
}

/** The sections a phone shows in its tab bar: those not put behind More. */
const inBar = (html: string) =>
	[...html.matchAll(/<li class="([^"]*)"><a href="([^"]+)"/g)]
		.filter((m) => !m[1].split(' ').includes('behind-more'))
		.map((m) => m[2]);

describe('the tab bar holds five; more sections go behind More', () => {
	it('five sections: all five in the bar, and no More', () => {
		expect(LINKS.map((l) => l.label)).toEqual(['Home', 'Plan', 'Update', 'Bills', 'Loans']);
		const html = render(AppNav).body;
		expect(inBar(html)).toHaveLength(MAX_TABS);
		expect(html).not.toContain('nav-more');
		// No inline style: the content security policy would refuse it.
		expect(html).not.toContain('style=');
	});

	it('seven sections: four in the bar, and More lists the other three', () => {
		const html = render(AppNav, { props: { links: links(2) } }).body;
		expect(inBar(html)).toEqual(['/', '/plan', '/checkin', '/schedule']);
		const sheet = html.slice(html.indexOf('data-testid="more-sheet"'));
		expect([...sheet.matchAll(/<a href="([^"]+)"/g)].map((m) => m[1])).toEqual([
			'/loans',
			'/goals',
			'/analytics'
		]);
		expect(html).toMatch(/<summary[^>]*>[\s\S]*<span[^>]*>More<\/span>/);
		// On a page behind More, the More tab is the current one, and the page is marked in its sheet.
		expect(html).toMatch(/<summary class="[^"]*\bcurrent\b/);
		expect(sheet).toMatch(/href="\/goals" aria-current="page"/);
		expect(html).not.toContain('style=');
	});

	it('every section stays in the page for the laptop sidebar, which shows them all', () => {
		const html = render(AppNav, { props: { links: links(3) } }).body;
		const bar = html.slice(0, html.indexOf('data-testid="more-sheet"'));
		expect([...bar.matchAll(/<a href="(\/[^"]*)"/g)].map((m) => m[1])).toEqual(
			links(3).map((l) => l.href)
		);
		expect(html.match(/<li class="[^"]*\bbehind-more\b/g)).toHaveLength(4);
	});
});
