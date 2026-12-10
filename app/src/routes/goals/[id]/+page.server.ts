import { error, fail, redirect } from '@sveltejs/kit';
import { getDb } from '#lib/server/db/index.ts';
import { setFlash } from '#lib/server/flash.ts';
import {
	checkGoal,
	depositToGoal,
	getGoal,
	listGoalEntries,
	removeGoal,
	removeGoalEntry,
	setGoalReached,
	updateGoal,
	withdrawFromGoal,
	type EntryResult
} from '#lib/server/money/goals.ts';
import {
	allowance,
	amountField,
	presentEntries,
	presentGoal
} from '#lib/server/money/goalsView.ts';
import { readForm, requireOwner } from '#lib/server/money/request.ts';
import { getOwner, loadPlan, ownerToday } from '#lib/server/money/store.ts';
import type { Actions, PageServerLoad } from './$types';

// Plain forms: no script needed, so none is sent.
export const csr = false;

/** A goal that is not the person's, or an address that is no number, is "not found". */
function goalId(params: { id: string }): number {
	if (!/^\d{1,9}$/.test(params.id)) error(404, 'Not found');
	return Number(params.id);
}

export const load: PageServerLoad = async ({ params, locals }) => {
	const ownerId = requireOwner(locals);
	const id = goalId(params);
	const db = await getDb();
	const now = new Date();
	const row = await getGoal(db, ownerId, id);
	if (!row) error(404, 'Not found');
	const plan = await loadPlan(db, ownerId, now);
	return {
		goal: presentGoal(row, plan),
		entries: presentEntries(await listGoalEntries(db, ownerId, id), plan.settings.currency),
		canTakeOut: row.saved > 0,
		allowance: await allowance(db, ownerId, now),
		edit: {
			name: row.name,
			target: amountField(row.target),
			date: row.targetOn ?? ''
		}
	};
};

/** The result of an entry action: a missing goal or entry is a 404, a refusal is words for the form. */
function settle(result: EntryResult): string | null {
	if (result.ok) return null;
	if ('notFound' in result) error(404, 'Not found');
	return result.problem;
}

export const actions: Actions = {
	/** Puts money in; it comes off the safe-to-spend number (ADR-0032). Reads `amount`. */
	deposit: async ({ params, request, locals, cookies }) => {
		const ownerId = requireOwner(locals);
		const id = goalId(params);
		const form = await readForm(request);
		const problem = settle(
			await depositToGoal(await getDb(), ownerId, id, form.amount, new Date())
		);
		if (problem) return fail(400, { deposit: { value: String(form.amount ?? ''), problem } });
		setFlash(cookies, 'goal-deposit');
		redirect(303, `/goals/${id}`);
	},

	/** Takes money back out; the number is left alone. Reads `amount`. */
	withdraw: async ({ params, request, locals, cookies }) => {
		const ownerId = requireOwner(locals);
		const id = goalId(params);
		const form = await readForm(request);
		const problem = settle(
			await withdrawFromGoal(await getDb(), ownerId, id, form.amount, new Date())
		);
		if (problem) return fail(400, { withdraw: { value: String(form.amount ?? ''), problem } });
		setFlash(cookies, 'goal-withdrawal');
		redirect(303, `/goals/${id}`);
	},

	/** Removes one entry made by mistake. Reads `entry`. */
	removeEntry: async ({ params, request, locals, cookies }) => {
		const ownerId = requireOwner(locals);
		const id = goalId(params);
		const form = await readForm(request);
		const entry = String(form.entry ?? '');
		if (!/^\d{1,9}$/.test(entry)) error(404, 'Not found');
		const problem = settle(await removeGoalEntry(await getDb(), ownerId, id, Number(entry)));
		if (problem) return fail(400, { entry: { id: entry, problem } });
		setFlash(cookies, 'goal-entry-removed');
		redirect(303, `/goals/${id}`);
	},

	/** A new name, target or day. Reads `name`, `target` and `date`. */
	update: async ({ params, request, locals }) => {
		const ownerId = requireOwner(locals);
		const id = goalId(params);
		const db = await getDb();
		const form = await readForm(request);
		const now = new Date();
		const values = {
			name: String(form.name ?? ''),
			target: String(form.target ?? ''),
			date: String(form.date ?? '')
		};
		const checked = checkGoal(form, ownerToday(await getOwner(db, ownerId), now));
		if (!checked.ok) return fail(400, { update: { values, problems: checked.problems } });
		if (!(await updateGoal(db, ownerId, id, checked.value, now))) error(404, 'Not found');
		redirect(303, `/goals/${id}`);
	},

	/** Marks it reached. */
	reach: async ({ params, locals, cookies }) => {
		const ownerId = requireOwner(locals);
		const id = goalId(params);
		if (!(await setGoalReached(await getDb(), ownerId, id, true, new Date()))) {
			error(404, 'Not found');
		}
		setFlash(cookies, 'goal-reached');
		redirect(303, `/goals/${id}`);
	},

	/** Back to saving for it. */
	reopen: async ({ params, locals, cookies }) => {
		const ownerId = requireOwner(locals);
		const id = goalId(params);
		if (!(await setGoalReached(await getDb(), ownerId, id, false, new Date()))) {
			error(404, 'Not found');
		}
		setFlash(cookies, 'goal-reopened');
		redirect(303, `/goals/${id}`);
	},

	/** Removes the goal and its entries; deposits that still counted go back to the number. */
	remove: async ({ params, locals, cookies }) => {
		const ownerId = requireOwner(locals);
		if (!(await removeGoal(await getDb(), ownerId, goalId(params)))) error(404, 'Not found');
		setFlash(cookies, 'goal-removed');
		redirect(303, '/goals');
	}
};
