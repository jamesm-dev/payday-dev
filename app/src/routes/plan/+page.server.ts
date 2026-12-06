import { error, fail, redirect } from '@sveltejs/kit';
import { getDb } from '#lib/server/db/index.ts';
import { setFlash } from '#lib/server/flash.ts';
import { buildPlan, PLAN_LENGTH } from '#lib/server/money/planView.ts';
import { readForm, requireOwner } from '#lib/server/money/request.ts';
import { payEarly, takeOffPart } from '#lib/server/money/homeMark.ts';
import type { Actions, PageServerLoad } from './$types';

// With a script, "Paid early" opens its box over the page, as on Home. Without one, every button
// is a plain form and the box comes with the page (`?pay=`).
export const load: PageServerLoad = async ({ locals }) => {
	const ownerId = requireOwner(locals);
	return { plan: await buildPlan(await getDb(), ownerId, new Date(), PLAN_LENGTH) };
};

const back = (form: Record<string, unknown>) => {
	const payday = String(form.payday ?? '');
	return /^\d{4}-\d{2}-\d{2}$/.test(payday) ? `/plan#paycheck-${payday}` : '/plan';
};

export const actions: Actions = {
	/**
	 * Marks one bill paid early (the whole of what is left, or the part typed), or takes the whole mark
	 * off. Every bill on the plan is still ahead, so the mark is an early payment (ADR-0020): it comes
	 * off the number at once, its paycheck stops holding it, and taking the mark off puts it back. A
	 * part comes off the same way and leaves the rest held (ADR-0034).
	 */
	paid: async ({ request, locals, cookies }) => {
		const ownerId = requireOwner(locals);
		const db = await getDb();
		const form = await readForm(request);
		const result = await payEarly(db, ownerId, form, new Date(), { window: false });
		if (!result.ok) {
			if (result.status === 404) error(404, 'Not found');
			return fail(400, { problems: { paid: result.problem }, typed: result.typed });
		}
		setFlash(cookies, result.paid ? 'marked-paid' : 'marked-unpaid');
		redirect(303, back(form));
	},

	/** Takes one part off a payment; a refusal shows in plain words. */
	takeOff: async ({ request, locals, cookies }) => {
		const ownerId = requireOwner(locals);
		const db = await getDb();
		const form = await readForm(request);
		const result = await takeOffPart(db, ownerId, form, new Date());
		if (!result.ok) return fail(400, { problems: { paid: result.problem }, typed: undefined });
		setFlash(cookies, 'marked-unpaid');
		redirect(303, back(form));
	}
};
