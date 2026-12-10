import type { Component } from 'svelte';
import type { ExpenseInBox } from './openExpense.ts';

/** The box an expense row opens over the page (ExpenseBox.svelte). */
export type ExpenseBoxComponent = Component<{ expense?: ExpenseInBox; onclose: () => void }>;

/**
 * A tap on an expense row, with script: opens the expense in a box over the page instead of going
 * to its own page, and hands the box's code to `show` the first time. A tap with a modifier key (a
 * new tab, a new window) stays a plain link, and anything that goes wrong falls back to the page.
 * Kept this small because it is in the home screen's first JavaScript; the box and the fetch are
 * loaded on the tap (openExpense.ts).
 */
export const expenseTap =
	(show: (box: ExpenseBoxComponent) => void) =>
	(event: MouseEvent & { currentTarget: EventTarget & HTMLAnchorElement }) => {
		if (event.defaultPrevented || event.button !== 0) return;
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		const href = event.currentTarget.getAttribute('href');
		if (!href) return;
		event.preventDefault();
		import('./openExpense.ts')
			.then((m) => m.openExpense(href))
			.then(
				(box) => (box ? show(box) : location.assign(href)),
				() => location.assign(href)
			);
	};
