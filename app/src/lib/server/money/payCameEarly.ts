/**
 * "I got my pay early", on the payday update's first page: the main pay's next payment moves to
 * today, as "Change one payment" on the pay's page would, so today is payday everywhere at once. The
 * update expects that pay, filled in, and the number and the Plan count from today. No new data: an
 * occurrence override written by the same writer, with the same checks, as the pay's page, where its
 * Undo puts the payment back on its own day.
 */
import { addDays, type CalDate } from '#lib/domain/dates.ts';
import { add, minor, type Minor } from '#lib/domain/money.ts';
import { paydays, primaryPay } from '#lib/domain/periods.ts';
import { expand, type Item, type Occurrence, type Override } from '#lib/domain/schedule.ts';
import type { Db } from '#lib/server/db/open.ts';
import { getOpenCheckIn } from './checkin.ts';
import { loadPlan, setOverride } from './store.ts';

/** How far ahead the next pay is looked for: past the longest gap between two paydays. */
const SEARCH_DAYS = 62;

/** Why the pay was not moved, in the page's words. Nothing changes when one is returned. */
export const PAY_EARLY_REFUSED = {
	open: 'Finish your payday update first, or start it again, then move your pay.',
	payday: 'Today is already payday.',
	none: 'No pay is coming on your schedule.'
} as const;

/** The main pay's next payday after today: its date, what it brings, and each payment on it. */
export type NextPay = { date: CalDate; amount: Minor; payments: Occurrence[] };

/**
 * The main pay's next payday after `today`: every main payment on that day (two main pays may share
 * it), or null when none is scheduled. Other income keeps its own date and is not part of it.
 */
export function nextMainPay(
	items: readonly Item[],
	overrides: readonly Override[],
	today: CalDate
): NextPay | null {
	const coming = expand(
		primaryPay(items),
		overrides,
		addDays(today, 1),
		addDays(today, SEARCH_DAYS)
	);
	if (coming.length === 0) return null;
	const date = coming[0].date;
	const payments = coming.filter((o) => o.date === date);
	return { date, amount: payments.reduce((sum, o) => add(sum, o.amount), minor(0)), payments };
}

/** What the first page offers on a day that is not payday: the next pay, or nothing. */
export function earlyPayOffer(
	items: readonly Item[],
	overrides: readonly Override[],
	today: CalDate
): NextPay | null {
	if (paydays(items, overrides, today, today).length > 0) return null;
	return nextMainPay(items, overrides, today);
}

export type PayCameEarly =
	{ ok: true; moved: { itemId: string; originalDate: CalDate }[] } | { ok: false; message: string };

/**
 * Moves the main pay's next payment to today. Refused, changing nothing, while a payday update is
 * open (its answers were read against the old paydays), on payday, or when no pay is coming. A
 * payment already changed keeps its changed amount; only its date moves.
 */
export async function payCameEarly(db: Db, ownerId: number, now: Date): Promise<PayCameEarly> {
	if (await getOpenCheckIn(db, ownerId)) return { ok: false, message: PAY_EARLY_REFUSED.open };
	const plan = await loadPlan(db, ownerId, now);
	const today = plan.today;
	if (paydays(plan.items, plan.overrides, today, today).length > 0) {
		return { ok: false, message: PAY_EARLY_REFUSED.payday };
	}
	const next = nextMainPay(plan.items, plan.overrides, today);
	if (!next) return { ok: false, message: PAY_EARLY_REFUSED.none };
	const moved: { itemId: string; originalDate: CalDate }[] = [];
	for (const payment of next.payments) {
		const held = plan.overrides.find(
			(o) => o.itemId === payment.itemId && o.originalDate === payment.originalDate
		);
		const amount = held?.action === 'change' ? held.amount : undefined;
		const done = await setOverride(db, ownerId, Number(payment.itemId), {
			action: 'change',
			originalDate: payment.originalDate,
			date: today,
			...(amount !== undefined ? { amount } : {})
		});
		if (!done.ok) return { ok: false, message: done.message };
		moved.push({ itemId: payment.itemId, originalDate: payment.originalDate });
	}
	return { ok: true, moved };
}
