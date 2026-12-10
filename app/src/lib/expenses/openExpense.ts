/**
 * Opens one expense in a box over the page it was tapped on (Home, or the Expenses list), with
 * script: its own page's data, fetched the way a link would, and a history entry at its address, so
 * Back closes the box and a reload shows its page. Loaded on the first tap, so none of it is in the
 * home screen's first JavaScript (its 60 KB budget, SPECS).
 */
import { preloadData, pushState } from '$app/navigation';
import { resolve } from '$app/paths';

/** What the box shows, kept in the history entry (`page.state.expense`). */
export type ExpenseInBox = {
	id: number;
	name: string;
	summary: string;
	counting: boolean;
	today: string;
	tags: string[];
	values: { amount: string; note: string; date: string; tags: string };
	/** The page under the box, loaded again once it is saved or removed. */
	back: string;
};

/** The box's code, once the expense is ready to show in it; null when only its page will do. */
export async function openExpense(href: string) {
	const [box, loaded] = await Promise.all([import('./ExpenseBox.svelte'), preloadData(href)]);
	if (loaded.type !== 'loaded' || loaded.status !== 200) return null;
	const d = loaded.data as Omit<ExpenseInBox, 'back'>;
	const expense: ExpenseInBox = {
		id: d.id,
		name: d.name,
		summary: d.summary,
		counting: d.counting,
		today: d.today,
		tags: d.tags,
		values: d.values,
		back: location.pathname
	};
	pushState(resolve('/expenses/[id]', { id: String(d.id) }), { expense });
	return box.default;
}
