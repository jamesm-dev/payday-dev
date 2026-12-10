import { fail, redirect } from '@sveltejs/kit';
import { getDb } from '#lib/server/db/index.ts';
import { setFlash } from '#lib/server/flash.ts';
import { checkGoal, addGoal } from '#lib/server/money/goals.ts';
import { readForm, requireOwner } from '#lib/server/money/request.ts';
import { getOwner, ownerToday } from '#lib/server/money/store.ts';
import type { Actions, PageServerLoad } from './$types';

// Plain form: no script needed, so none is sent.
export const csr = false;

export const load: PageServerLoad = async ({ locals }) => {
	requireOwner(locals);
	return {};
};

export const actions: Actions = {
	default: async ({ request, locals, cookies }) => {
		const ownerId = requireOwner(locals);
		const db = await getDb();
		const form = await readForm(request);
		const now = new Date();
		const values = {
			name: String(form.name ?? ''),
			target: String(form.target ?? ''),
			date: String(form.date ?? '')
		};
		const checked = checkGoal(form, ownerToday(await getOwner(db, ownerId), now));
		if (!checked.ok) return fail(400, { values, problems: checked.problems });
		const added = await addGoal(db, ownerId, checked.value, now);
		if (!added.ok) return fail(400, { values, problems: { form: added.problem } });
		setFlash(cookies, 'goal-added');
		redirect(303, '/goals');
	}
};
