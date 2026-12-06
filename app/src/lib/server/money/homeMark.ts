/**
 * "Paid early" from the home screen's list of what is kept aside (TSK-342C1F) and from the plan, now
 * asking how much (TSK-E6EBA6, ADR-0034). It uses the plan's own checks and the same locked writers.
 * The home screen adds one rule: only a payment still ahead of today and due on or before the next
 * payday is marked there (the plan marks the later ones).
 *
 * A form that asks how much carries `amount` and `shownLeft` (what the page showed as left). The
 * whole of what is left is a whole mark (`setPaidMark`, which now means "the rest is paid"); less is
 * a part (`addPaidPart`). A form without `amount` is the older whole-payment form and marks the whole.
 * The home screen's choices send all of what is left or half of it as `amount`, or `other` with the
 * amount typed beside it in `otherAmount`.
 */
import type { CalDate } from '#lib/domain/dates.ts';
import { ledger, leftOn } from '#lib/domain/carry.ts';
import { minor, type Minor } from '#lib/domain/money.ts';
import { nextPayday } from '#lib/domain/periods.ts';
import { expand, type Item } from '#lib/domain/schedule.ts';
import { moneyText } from '#lib/format.ts';
import { lockOwner } from '#lib/server/db/lock.ts';
import type { Db } from '#lib/server/db/open.ts';
import { paidPart } from '#lib/server/db/schema.ts';
import { eq } from 'drizzle-orm';
import { listOutstanding } from './checkin.ts';
import {
	addPaidPart,
	getItem,
	getOwner,
	listCarryAnswers,
	listPaidParts,
	loadPlan,
	PART_STALE,
	removePaidPart,
	setPaidMark,
	standingPaidMarks
} from './store.ts';
import { checkPaidEarly } from './validate.ts';

export const NOT_BEFORE_PAYDAY = 'Only a bill due before your next payday can be paid early here.';

/** What was typed, so a refused form can show it again. */
/** A refused "Paid early", as typed: the box shows it again. `from` is "elsewhere" when chosen. */
export type Typed = { itemId: string; originalDate: string; amount: string; from?: 'elsewhere' };

export type HomeMarkResult =
	| { ok: true; paid: boolean; part?: true }
	| { ok: false; status: 404 }
	| { ok: false; status: 400; problem: string; typed?: Typed };

/** Whole units with exactly two decimals, from integer minor units, for filling a field. */
export function decimalText(minorUnits: number): string {
	const sign = minorUnits < 0 ? '-' : '';
	const abs = Math.abs(minorUnits);
	return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/**
 * What is left to pay on one payment right now, by the engine's walk, or null when the payment is
 * not on the schedule. The same answer the page showed as `shownLeft`, so a stale page is caught.
 */
async function leftToPay(
	db: Db,
	ownerId: number,
	item: Item,
	originalDate: CalDate,
	now: Date
): Promise<{ left: Minor; currency: string | null } | null> {
	const plan = await loadPlan(db, ownerId, now);
	const change = plan.overrides.find(
		(o) => o.itemId === item.id && o.originalDate === originalDate
	);
	const due = change?.action === 'change' && change.date ? change.date : originalDate;
	const occurrence = expand([item], plan.overrides, due, due).find(
		(o) => o.originalDate === originalDate
	);
	if (!occurrence) return null;
	const zone = plan.settings.timeZone;
	const missed = new Set(
		(await listOutstanding(db, ownerId, plan.items)).map((o) => `${o.itemId}|${o.originalDate}`)
	);
	const walk = ledger({
		items: [item],
		overrides: plan.overrides,
		today: plan.today,
		paidParts: await listPaidParts(db, ownerId, [item], zone),
		paidMarks: await standingPaidMarks(db, ownerId, [item], zone),
		carryAnswers: await listCarryAnswers(db, ownerId, [item]),
		missed
	});
	return { left: leftOn(walk, occurrence), currency: plan.settings.currency };
}

/**
 * Marks one payment paid early (the whole of what is left, or a part of it), or takes the whole mark
 * off. `window` is the home screen's rule: only a payment due before the next payday.
 */
export async function payEarly(
	db: Db,
	ownerId: number,
	form: Record<string, unknown>,
	now: Date,
	options: { window: boolean }
): Promise<HomeMarkResult> {
	// "Another amount": the amount is the one typed beside it, and an empty one is refused, never
	// read as the whole.
	if (form.amount === 'other') form = { ...form, amount: form.otherAmount ?? '' };
	const raw = String(form.itemId ?? '');
	const item = /^\d{1,9}$/.test(raw) ? await getItem(db, ownerId, Number(raw)) : null;
	if (!item) return { ok: false, status: 404 };
	const typed: Typed | undefined =
		form.amount === undefined
			? undefined
			: {
					itemId: raw,
					originalDate: String(form.originalDate ?? ''),
					amount: String(form.amount),
					...(form.from === 'elsewhere' ? { from: 'elsewhere' as const } : {})
				};
	const refuse = (problem: string): HomeMarkResult => ({
		ok: false,
		status: 400,
		problem,
		...(typed ? { typed } : {})
	});
	const checked = checkPaidEarly(item, form);
	if (!checked.ok) return refuse(Object.values(checked.problems)[0]);
	const { originalDate, paid, amount, shownLeft, fromElsewhere } = checked.value;
	if (paid && options.window) {
		const plan = await loadPlan(db, ownerId, now);
		const next = nextPayday(plan.items, plan.overrides, plan.today);
		const change = plan.overrides.find(
			(o) => o.itemId === item.id && o.originalDate === originalDate
		);
		const due = change?.action === 'change' && change.date ? change.date : originalDate;
		const occurrence = expand([item], plan.overrides, due, due).find(
			(o) => o.originalDate === originalDate
		);
		if (!occurrence || !next || occurrence.date <= plan.today || occurrence.date > next) {
			return refuse(NOT_BEFORE_PAYDAY);
		}
	}
	if (!paid || amount === null) {
		await setPaidMark(db, ownerId, Number(item.id), originalDate, paid, now, fromElsewhere);
		return { ok: true, paid };
	}

	// How much: the page's own figure must still be what is left, so a double tap or a stale page
	// cannot pay twice.
	const current = await leftToPay(db, ownerId, item, originalDate, now);
	if (!current) return refuse('That payment is not on the schedule.');
	const { left, currency } = current;
	if (shownLeft !== left) return refuse(PART_STALE);
	if (left <= 0) return refuse('Nothing is left to pay on this one.');
	if (amount > left) return refuse(`That is more than is left (${moneyText(left, currency)}).`);
	if (amount === left) {
		// The figure is checked again under the owner lock, in the same step as the write: a part
		// taken off from another device in between would otherwise let the mark pay more than was left.
		const marked = await db.transaction(async (tx) => {
			await lockOwner(tx, ownerId);
			const again = await leftToPay(tx, ownerId, item, originalDate, now);
			if (!again || again.left !== shownLeft) return PART_STALE;
			await setPaidMark(tx, ownerId, Number(item.id), originalDate, true, now, fromElsewhere);
			return null;
		});
		if (marked !== null) return refuse(marked);
		return { ok: true, paid: true };
	}
	const added = await addPaidPart(
		db,
		ownerId,
		{
			itemId: Number(item.id),
			originalDate,
			amount: minor(amount),
			shownLeft: minor(left),
			fromElsewhere
		},
		now
	);
	if (!added.ok) return refuse(added.message);
	return { ok: true, paid: true, part: true };
}

export function markPaidEarlyFromHome(
	db: Db,
	ownerId: number,
	form: Record<string, unknown>,
	now: Date
): Promise<HomeMarkResult> {
	return payEarly(db, ownerId, form, now, { window: true });
}

export const PART_UNDER_MARK =
	'This one is marked paid early as a whole. Tap Undo first, then take the part off.';

export type TakeOffResult = { ok: true } | { ok: false; problem: string };

/** Takes one part off a payment (its refusal, in plain words, comes from the writer). */
export async function takeOffPart(
	db: Db,
	ownerId: number,
	form: Record<string, unknown>,
	now: Date
): Promise<TakeOffResult> {
	const raw = String(form.partId ?? '');
	if (!/^\d{1,9}$/.test(raw)) {
		return { ok: false, problem: 'That part could not be found. Go back and try again.' };
	}
	return db.transaction(async (tx) => {
		await lockOwner(tx, ownerId);
		// Under a whole "paid early" mark the part is inside that mark: taking it off would make the
		// mark pay more, not less. The mark comes off first.
		const [row] = await tx
			.select()
			.from(paidPart)
			.where(eq(paidPart.id, Number(raw)));
		const item = row ? await getItem(tx, ownerId, row.itemId) : null;
		if (item) {
			const settings = await getOwner(tx, ownerId);
			const marks = await standingPaidMarks(tx, ownerId, [item], settings.timeZone);
			if (marks.some((m) => m.originalDate === row.originalDate)) {
				return { ok: false as const, problem: PART_UNDER_MARK };
			}
		}
		const removed = await removePaidPart(tx, ownerId, Number(raw), now);
		return removed.ok ? { ok: true as const } : { ok: false as const, problem: removed.message };
	});
}
