/**
 * The plan for the next paychecks, as words ready to print. The server does all of it, like the home
 * number, so the browser gets text and nothing to compute.
 */
import type { CalDate } from '#lib/domain/dates.ts';
import { ledger, entryFor, type Ledger } from '#lib/domain/carry.ts';
import { previousPayday } from '#lib/domain/periods.ts';
import { owedNow, planPaychecks, type Paycheck } from '#lib/domain/plan.ts';
import type { Item } from '#lib/domain/schedule.ts';
import { dateText, moneyText } from '#lib/format.ts';
import type { Db } from '#lib/server/db/open.ts';
import { listOutstanding } from './checkin.ts';
import { occurrenceKey } from './checkinForm.ts';
import { decimalText } from './homeMark.ts';
import { leftWords, shortDate } from './home.ts';
import {
	listCarryAnswers,
	listPaidParts,
	loadPlan,
	paidOccurrences,
	standingPaidMarks
} from './store.ts';

/** How many paychecks the plan shows, and so which ones can be exported. */
export const PLAN_LENGTH = 6;

/** What the plan knows beyond the schedule: each item's labels, and which payments are paid. */
export type Marks = {
	items: readonly Item[];
	paid: ReadonlySet<string>;
	/** The walk over parts and carries (ADR-0034): what each line says it has left, and its parts. */
	walk?: Ledger;
};

export type PaycheckView = {
	/** The ISO payday, for a stable test id. */
	iso: string;
	/** "Friday, Nov 13" */
	payday: string;
	/** "Friday, Nov 27": the payday after, where this paycheck's span ends. */
	ends: string;
	pay: string;
	covers: {
		name: string;
		date: string;
		amount: string;
		/** The occurrence, for the paid form: its item and the date its rule gave it. */
		itemId: string;
		originalDate: string;
		paid: boolean;
		/** Paid before its due date: this paycheck does not hold it back (ADR-0020). */
		paidEarly: boolean;
		/** "Fri, Nov 6 2026": the day it was paid early, when it was. */
		paidOn: string | null;
		/** Paid early from somewhere else than the account (ADR-0020, amended 2026-12-07). */
		elsewhere: boolean;
		optional: boolean;
		group: string | null;
		/** "$75.00 left of $150.00", "$150.00 + $75.00 unpaid from Oct 25", "Paid early: ...", or null. */
		note: string | null;
		/** A payday update answered it: nothing is held back for it any more. */
		answered: boolean;
		/** Still to pay and open to "Paid early", with the amount to start from and to send back. */
		canPay: boolean;
		leftMinor: number;
		leftField: string;
		/** "$700.00": what is left, the "Full" choice in the Paid early box. */
		left: string;
		/** Half of what is left, the box's "Half" choice, when it is a real part of it. */
		half?: { amount: string; field: string };
		/** Due by the next payday: the number already holds it back, so paying it early leaves the number as it is. */
		heldNow: boolean;
		/** The parts paid early on it, each of which can be taken off. */
		parts: { id: string; amount: string; paidOn: string; elsewhere: boolean }[];
		/** A carry in a payment after the next payday: the carry, not the payment, is held back now. */
		carryHeldNow: string | null;
	}[];
	coversTotal: string;
	setAsides: { name: string; share: string; due: string }[];
	setAsideTotal: string;
	/** What is left, or what is missing as a negative amount. */
	left: string;
	short: boolean;
	shortBy: string;
	/** "A month with three paychecks", or null. */
	monthNote: string | null;
	/** True when this is the extra, third paycheck of its month. */
	isExtra: boolean;
	isToday: boolean;
};

export function presentPaycheck(
	p: Paycheck,
	today: CalDate,
	currency: string | null,
	marks: Marks = { items: [], paid: new Set() },
	/** The day of the next payday after today, where the number's window ends; null when unknown. */
	next: CalDate | null = null
): PaycheckView {
	const money = (n: number) => moneyText(n, currency);
	const itemOf = (id: string) => marks.items.find((i) => i.id === id);
	return {
		iso: p.payday,
		payday: dateText(p.payday),
		ends: dateText(p.ends),
		pay: money(p.pay),
		covers: p.covers.flatMap((o) => {
			const paid = marks.paid.has(occurrenceKey(o.itemId, o.originalDate));
			const entry = marks.walk ? entryFor(marks.walk, o.itemId, o.originalDate) : undefined;
			// A payment a payday update answered shows what was actually paid on it (its parts and the
			// answer); the unpaid rest is in the next payment's line, so it is not shown twice. Nothing
			// paid, no line.
			const paidAtUpdate = o.answered && entry ? entry.partsTotal + entry.answerPaid : null;
			if (paidAtUpdate === 0) return [];
			const left = o.left ?? o.amount;
			const carried = o.carriedIn ?? 0;
			const from = carried > 0 && o.carriedFrom ? shortDate(o.carriedFrom, today) : null;
			const paidParts = o.paidSoFar ?? 0;
			let note: string | null = null;
			if (o.paidEarly && carried > 0 && from) {
				// A whole mark that paid what carried too: what it paid, and where it came from.
				note = `Paid early: ${money(o.amount + carried)} (${money(o.amount)} + ${money(carried)} from ${from})`;
			} else if (o.paidEarly && paidParts > 0 && o.left === 0) {
				note = `Paid early in parts: ${money(paidParts)}`;
			} else if (o.paidEarly && paidParts > 0) {
				note = `Paid early: ${money(paidParts)} in parts, then the rest`;
			} else if (!o.paidEarly && !o.answered) {
				note =
					leftWords(
						{
							left,
							full: o.full,
							paidSoFar: o.paidSoFar,
							carriedIn: o.carriedIn,
							carriedFrom: o.carriedFrom,
							carryLeft: entry?.carryLeft
						},
						money,
						today
					) ?? null;
			}
			const canPay = !paid && !o.paidEarly && !o.answered && left > 0;
			const half = Math.round(left / 2);
			return [
				{
					name: o.name,
					date: dateText(o.date),
					amount: money(paidAtUpdate ?? o.amount),
					itemId: o.itemId,
					originalDate: o.originalDate,
					paid,
					paidEarly: o.paidEarly === true,
					paidOn: o.paidOn ? dateText(o.paidOn) : null,
					elsewhere: o.elsewhere === true,
					optional: itemOf(o.itemId)?.optional === true,
					group: itemOf(o.itemId)?.group ?? null,
					note,
					// Without a walk (a caller that passes none) what was paid is unknown: no
					// "Paid at your payday update" label over the payment's full amount.
					answered: o.answered === true && paidAtUpdate !== null,
					canPay,
					leftMinor: left,
					leftField: decimalText(left),
					left: money(left),
					heldNow: next !== null && o.date <= next,
					...(canPay && half > 0 && half < left
						? { half: { amount: money(half), field: decimalText(half) } }
						: {}),
					// Under a standing whole mark the parts are inside it: nothing to take off (Undo first).
					parts: (paid ? [] : (entry?.parts ?? [])).map((part) => ({
						id: part.id,
						amount: money(part.amount),
						paidOn: dateText(part.paidOn),
						elsewhere: part.elsewhere === true
					})),
					carryHeldNow:
						carried > 0 && next !== null && o.date > next && !o.paidEarly && !o.answered
							? `${money(carried)} of it is held back from your number now`
							: null
				}
			];
		}),
		coversTotal: money(p.coversTotal),
		setAsides: p.setAsides.map((s) => ({
			name: s.name,
			share: money(s.share),
			due: `${money(s.amount)} due ${dateText(s.dueDate)}`
		})),
		setAsideTotal: money(p.setAsideTotal),
		left: money(p.left),
		short: p.short,
		shortBy: money(p.shortBy),
		monthNote: p.thirdPaycheckMonth
			? p.nthInMonth === 3
				? 'The extra paycheck: your third this month'
				: 'A month with three paychecks'
			: null,
		isExtra: p.thirdPaycheckMonth && p.nthInMonth === 3,
		isToday: p.payday === today
	};
}

/** An unpaid amount no listed paycheck shows inside a payment: held back now, on its own. */
export type OwedLine = { name: string; amount: string; from: string; text: string; apart: boolean };

export type PlanPage =
	| {
			state: 'ready';
			today: string;
			/**
			 * "This paycheck": on a day that is not payday, the pay already received and what it still
			 * pays after today, up to and including the next payday. Null on payday (the first paycheck
			 * is today's) and before the first pay.
			 */
			current: PaycheckView | null;
			paychecks: PaycheckView[];
			owed: OwedLine[];
	  }
	| { state: 'empty'; today: string };

/** The next `count` paychecks from today, in words. Empty when no pay is scheduled. */
export async function buildPlan(
	db: Db,
	ownerId: number,
	now: Date,
	count = PLAN_LENGTH
): Promise<PlanPage> {
	const plan = await loadPlan(db, ownerId, now);
	const zone = plan.settings.timeZone;
	const paidMarks = await standingPaidMarks(db, ownerId, plan.items, zone);
	const paidParts = await listPaidParts(db, ownerId, plan.items, zone);
	const carryAnswers = await listCarryAnswers(db, ownerId, plan.items);
	const missed = new Set(
		(await listOutstanding(db, ownerId, plan.items)).map((o) => `${o.itemId}|${o.originalDate}`)
	);
	// One walk for the paychecks and for what is still owed from before.
	const walk = ledger({
		items: plan.items,
		overrides: plan.overrides,
		today: plan.today,
		paidParts,
		paidMarks,
		carryAnswers,
		missed
	});
	const carry = { ledger: walk, carryAnswers, paidParts, today: plan.today };
	const paychecks = planPaychecks(plan.items, plan.overrides, plan.today, count, paidMarks, carry);
	if (paychecks.length === 0) return { state: 'empty', today: plan.today };
	const marks = { items: plan.items, paid: await paidOccurrences(db, ownerId, plan.items), walk };
	// Where the number's window ends: the first payday after today.
	const first = paychecks[0];
	const next = first.payday > plan.today ? first.payday : first.ends;
	const current =
		first.payday > plan.today
			? currentPaycheck(plan.items, plan.overrides, plan.today, first.payday, paidMarks, carry)
			: null;
	const currency = plan.settings.currency;
	return {
		state: 'ready',
		today: plan.today,
		current: current ? presentPaycheck(current, plan.today, currency, marks, next) : null,
		paychecks: paychecks.map((p) => presentPaycheck(p, plan.today, currency, marks, next)),
		// A carry shown inside a payment on "This paycheck" is not listed again on its own.
		owed: owedNow(current ? [current, ...paychecks] : paychecks, walk, plan.items).map((o) => {
			const amount = moneyText(o.amount, currency);
			const from = shortDate(o.carriedFrom, plan.today);
			return {
				name: o.name,
				amount,
				from,
				text: `${amount} unpaid from ${from}`,
				apart: o.apart
			};
		})
	};
}

/**
 * The paycheck under way: from the last payday, with the same walk of parts, marks and carries as
 * the others, cut to the payments still ahead of today (what Home's "Already spoken for" holds). Null
 * with no payday before today, or when the last payday's span does not end at the next payday.
 */
function currentPaycheck(
	items: Parameters<typeof planPaychecks>[0],
	overrides: Parameters<typeof planPaychecks>[1],
	today: CalDate,
	next: CalDate,
	paidMarks: Parameters<typeof planPaychecks>[4],
	carry: Parameters<typeof planPaychecks>[5]
): Paycheck | null {
	const last = previousPayday(items, overrides, today);
	if (!last) return null;
	const [p] = planPaychecks(items, overrides, last, 1, paidMarks, carry);
	if (!p || p.payday !== last || p.ends !== next) return null;
	return { ...p, covers: p.covers.filter((o) => o.date > today) };
}
