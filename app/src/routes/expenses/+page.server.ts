import { redirect } from '@sveltejs/kit';
import { dateText, moneyText } from '#lib/format.ts';
import { getDb } from '#lib/server/db/index.ts';
import { listExpenseDays } from '#lib/server/money/expenses.ts';
import { requireOwner } from '#lib/server/money/request.ts';
import { getOwner } from '#lib/server/money/store.ts';
import { expenseTagNames } from '#lib/server/money/tags.ts';
import type { PageServerLoad } from './$types';

// Script is sent: a tap on an expense opens it in a box over the list (ExpenseBox.svelte). Without
// it, each row is a plain link to the expense's own page.

export const load: PageServerLoad = async ({ locals }) => {
	const ownerId = requireOwner(locals);
	const db = await getDb();
	const owner = await getOwner(db, ownerId);
	if (owner.setupStep !== null) redirect(303, '/setup');
	const money = (n: number) => moneyText(n, owner.currency);
	const days = await listExpenseDays(db, ownerId);
	const tags = await expenseTagNames(
		db,
		ownerId,
		days.flatMap((d) => d.expenses.map((e) => e.id))
	);
	return {
		days: days.map((day) => ({
			date: day.date as string,
			title: dateText(day.date),
			total: money(day.total),
			expenses: day.expenses.map((e) => ({
				id: e.id,
				name: e.note ?? 'Expense',
				amount: money(e.amount),
				tags: (tags.get(e.id) ?? []).join(', ')
			}))
		}))
	};
};
