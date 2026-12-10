import { error, fail, redirect } from '@sveltejs/kit';
import { dateText, moneyText } from '#lib/format.ts';
import { getDb } from '#lib/server/db/index.ts';
import { setFlash } from '#lib/server/flash.ts';
import {
	expenseCounts,
	getExpense,
	removeExpense,
	updateExpense
} from '#lib/server/money/expenses.ts';
import { readForm, requireOwner } from '#lib/server/money/request.ts';
import { getOwner, ownerToday } from '#lib/server/money/store.ts';
import { TagRefused, expenseTagNames, listTags } from '#lib/server/money/tags.ts';
import { checkExpense } from '#lib/server/money/validate.ts';
import type { Actions, PageServerLoad } from './$types';

// The script is sent for the tag field's pills and the date field's calendar; with it off, the form
// works the same (tags typed with commas, the phone's own date picker).

/** Whole units with exactly two decimals, from integer minor units, for refilling an input. */
const toDecimal = (n: number) => `${Math.floor(n / 100)}.${String(n % 100).padStart(2, '0')}`;

function expenseId(params: { id: string }): number {
	if (!/^\d{1,9}$/.test(params.id)) error(404, 'Not found');
	return Number(params.id);
}

export const load: PageServerLoad = async ({ params, locals }) => {
	const ownerId = requireOwner(locals);
	const db = await getDb();
	const record = await getExpense(db, ownerId, expenseId(params));
	if (!record) error(404, 'Not found');
	const owner = await getOwner(db, ownerId);
	return {
		id: record.id,
		name: record.note ?? 'Expense',
		summary: `${moneyText(record.amount, owner.currency)} on ${dateText(record.spentOn)}`,
		// A newer balance may already include it, and then it no longer lowers the number (ADR-0012).
		counting: await expenseCounts(db, ownerId, record),
		today: ownerToday(owner, new Date()) as string,
		tags: (await listTags(db, ownerId)).map((t) => t.name),
		values: {
			amount: toDecimal(record.amount),
			note: record.note ?? '',
			date: record.spentOn as string,
			tags: ((await expenseTagNames(db, ownerId, [record.id])).get(record.id) ?? []).join(', ')
		}
	};
};

export const actions: Actions = {
	save: async ({ params, request, locals, cookies }) => {
		const ownerId = requireOwner(locals);
		const db = await getDb();
		const id = expenseId(params);
		if (!(await getExpense(db, ownerId, id))) error(404, 'Not found');
		const form = await readForm(request);
		const values = {
			amount: String(form.amount ?? ''),
			note: String(form.note ?? ''),
			date: String(form.date ?? ''),
			tags: String(form.tags ?? '')
		};
		const now = new Date();
		const checked = checkExpense(form, ownerToday(await getOwner(db, ownerId), now));
		if (!checked.ok) return fail(400, { values, problems: checked.problems });
		try {
			await updateExpense(db, ownerId, id, checked.value, now);
		} catch (e) {
			if (!(e instanceof TagRefused)) throw e;
			return fail(400, { values, problems: { tags: e.message } as Record<string, string> });
		}
		setFlash(cookies, 'expense-changed');
		redirect(303, '/');
	},

	remove: async ({ params, locals, cookies }) => {
		const ownerId = requireOwner(locals);
		if (!(await removeExpense(await getDb(), ownerId, expenseId(params)))) error(404, 'Not found');
		setFlash(cookies, 'expense-removed');
		redirect(303, '/');
	}
};
