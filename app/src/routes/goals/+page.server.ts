import { redirect } from '@sveltejs/kit';
import { getDb } from '#lib/server/db/index.ts';
import { listGoals } from '#lib/server/money/goals.ts';
import { presentGoal } from '#lib/server/money/goalsView.ts';
import { requireOwner } from '#lib/server/money/request.ts';
import { getOwner, loadPlan } from '#lib/server/money/store.ts';
import type { PageServerLoad } from './$types';

// Plain text, forms and links: no script needed, so none is sent.
export const csr = false;

export const load: PageServerLoad = async ({ locals }) => {
	const ownerId = requireOwner(locals);
	const db = await getDb();
	if ((await getOwner(db, ownerId)).setupStep !== null) redirect(303, '/setup');
	const plan = await loadPlan(db, ownerId, new Date());
	const goals = await listGoals(db, ownerId);
	return { goals: goals.map((g) => presentGoal(g, plan)) };
};
