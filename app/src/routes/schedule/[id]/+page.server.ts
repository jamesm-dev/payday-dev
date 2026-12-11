import { error, fail, redirect, type Cookies } from '@sveltejs/kit';
import { primaryPay } from '#lib/domain/periods.ts';
import { dateText, moneyText, ruleText } from '#lib/format.ts';
import { getDb } from '#lib/server/db/index.ts';
import { setFlash } from '#lib/server/flash.ts';
import { itemId, mustGetItem, toDecimal } from '#lib/server/money/itemPage.ts';
import { loanForItem } from '#lib/server/money/loans.ts';
import { readForm, requireOwner } from '#lib/server/money/request.ts';
import { setPayEnd } from '#lib/server/money/rhythm.ts';
import { loadPlan, removeOverride, setOverride } from '#lib/server/money/store.ts';
import { upcoming } from '#lib/server/money/upcoming.ts';
import { checkDate, checkEnd, checkOverride } from '#lib/server/money/validate.ts';
import type { Actions, PageServerLoad } from './$types';

/*
 * Editing it is its own page, `/schedule/[id]/edit`. These screens are plain forms and links that
 * work the same with JavaScript off. The script is sent only for the date fields' calendar (a mouse gets a calendar; a phone keeps its own date picker).
 * Every field stays hydration-safe: empty values are left unbound, so nothing typed in before the
 * script arrived is reset.
 */

export const load: PageServerLoad = async ({ params, locals }) => {
	const ownerId = requireOwner(locals);
	const id = itemId(params);
	const db = await getDb();
	const plan = await loadPlan(db, ownerId, new Date());
	const item = plan.items.find((i) => i.id === String(id));
	if (!item) error(404, 'Not found');
	const loan = await loanForItem(db, ownerId, id);
	const { today, settings } = plan;
	const money = (n: number) => moneyText(n, settings.currency);

	return {
		item: {
			id: item.id,
			kind: item.kind,
			name: item.name,
			rule: ruleText(item.rule),
			amount: money(item.amount),
			ended: item.endsOn !== undefined && item.endsOn < today,
			endsOn: item.endsOn ? dateText(item.endsOn) : null
		},
		// The main pay's rhythm is changed in Settings, which the page says.
		mainRule:
			item.kind === 'income' && primaryPay(plan.items).some((i) => i.id === item.id)
				? ruleText(item.rule)
				: null,
		today,
		loan: loan ? { id: loan.id, name: loan.name } : null,
		payments: upcoming(item, plan.overrides, today).map((u) => ({
			originalDate: u.originalDate,
			status: u.status,
			date: dateText(u.date),
			was: u.status === 'changed' ? dateText(u.originalDate) : null,
			amount: money(u.amount),
			amountField: toDecimal(u.amount),
			newDate: u.date
		}))
	};
};

export const actions: Actions = {
	/** Ends it on a date. The item and its history stay; it just stops producing payments. */
	end: async ({ params, request, locals, cookies }) => {
		const ownerId = requireOwner(locals);
		const db = await getDb();
		const id = itemId(params);
		const item = await mustGetItem(db, ownerId, id);
		const form = await readForm(request);
		const checked = checkEnd(item.startsOn, form.endsOn);
		if (!checked.ok) {
			return fail(400, {
				action: 'end',
				problems: checked.problems,
				typedEnd: String(form.endsOn ?? '')
			});
		}
		const ended = await setPayEnd(db, ownerId, id, checked.value);
		if (!ended.ok) {
			// Refused (for one, while a payment it would remove is marked paid early): keep the typed day.
			return fail(400, {
				action: 'end',
				problems: { endsOn: ended.problem },
				typedEnd: String(form.endsOn ?? '')
			});
		}
		setFlash(cookies, 'item-ended');
		redirect(303, '/schedule');
	},

	resume: async ({ params, locals, cookies }) => {
		const ownerId = requireOwner(locals);
		const db = await getDb();
		const id = itemId(params);
		await mustGetItem(db, ownerId, id);
		const resumed = await setPayEnd(db, ownerId, id, null);
		if (!resumed.ok) return fail(400, { action: 'resume', problems: { endsOn: resumed.problem } });
		setFlash(cookies, 'item-resumed');
		redirect(303, `/schedule/${id}`);
	},

	skip: async ({ params, request, locals, cookies }) =>
		overrideAction('skip', params, request, locals, cookies),
	change: async ({ params, request, locals, cookies }) =>
		overrideAction('change', params, request, locals, cookies),

	/** Undo: the payment goes back to what its rule says. */
	undo: async ({ params, request, locals, cookies }) => {
		const ownerId = requireOwner(locals);
		const db = await getDb();
		const id = itemId(params);
		await mustGetItem(db, ownerId, id);
		const date = checkDate((await readForm(request)).originalDate, 'which payment');
		if (date.ok) {
			// Refused while parts or a whole early mark stand on the payment: say so, never "undone".
			const undone = await removeOverride(db, ownerId, id, date.value);
			if (!undone.ok) {
				return fail(400, {
					action: 'undo' as const,
					originalDate: date.value,
					problems: { undo: undone.message }
				});
			}
			setFlash(cookies, 'payment-undone');
		}
		redirect(303, `/schedule/${id}`);
	}
};

/** The date and amount typed into a change, so a refused one keeps them. */
const typedChange = (form: Record<string, unknown>) => ({
	date: String(form.date ?? ''),
	amount: String(form.amount ?? '')
});

async function overrideAction(
	action: 'skip' | 'change',
	params: { id: string },
	request: Request,
	locals: App.Locals,
	cookies: Cookies
) {
	const ownerId = requireOwner(locals);
	const db = await getDb();
	const id = itemId(params);
	const item = await mustGetItem(db, ownerId, id);
	const form = await readForm(request);
	const checked = checkOverride(item, action, form);
	if (!checked.ok) {
		return fail(400, {
			action,
			originalDate: String(form.originalDate ?? ''),
			typed: typedChange(form),
			problems: checked.problems
		});
	}
	// A skip is refused while the payment is marked paid early: the money has left, and skipping it
	// would put it back in the number (setOverride says so in plain words).
	const saved = await setOverride(db, ownerId, id, checked.value);
	if (!saved.ok) {
		return fail(400, {
			action,
			originalDate: String(form.originalDate ?? ''),
			typed: typedChange(form),
			problems: { skip: saved.message }
		});
	}
	setFlash(cookies, action === 'skip' ? 'payment-skipped' : 'payment-changed');
	redirect(303, `/schedule/${id}`);
}
