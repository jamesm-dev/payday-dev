import { addDays, dateParts, lastDayOfMonth, calDate, type CalDate } from './dates.ts';
import { minor, splitEvenly, sub, sum, type Minor } from './money.ts';
import { longestPaydayGap, paydays, primaryPay } from './periods.ts';
import { ledger as walkLedger, type Ledger } from './carry.ts';
import { earlyKey, earlyPayments } from './safeToSpend.ts';
import {
	expand,
	type CarryAnswer,
	type Item,
	type ItemKind,
	type Occurrence,
	type Override,
	type PaidMark,
	type PaidPart
} from './schedule.ts';

/** How far to look for a yearly bill's due date either side of a payday. */
const CYCLE_SEARCH_DAYS = 400;
/** Extra days after the paydays' span, so the horizon never ends short of the last payday. */
const SLACK_DAYS = 62;

/** What one payday puts aside toward one quarterly or yearly bill. */
export type SetAsideShare = {
	itemId: string;
	name: string;
	/** This payday's share of the bill. */
	share: Minor;
	dueDate: CalDate;
	/** The full amount of the bill. */
	amount: Minor;
};

/**
 * A bill or loan payment a paycheck covers. `paidEarly` is set when it was marked paid before its due
 * date (ADR-0020): the line stays, with the day it was paid in `paidOn`, but the paycheck no longer
 * holds it back. The flag is absent otherwise.
 */
export type CoverLine = Occurrence & {
	paidEarly?: true;
	paidOn?: CalDate;
	/** Its whole mark was paid from somewhere else than the account (ADR-0020, 2026-12-07). */
	elsewhere?: true;
	/**
	 * Set when parts or a carry touch the line (ADR-0034), with the meaning they have on a reserved
	 * line: `amount` and `left` are what is left to pay (the carry in included), `full` is the
	 * payment's own amount, `paidSoFar` what parts paid, `carriedIn` and `carriedFrom` the unpaid
	 * amount that came from an earlier payment and the date of the earliest.
	 */
	full?: Minor;
	left?: Minor;
	paidSoFar?: Minor;
	carriedIn?: Minor;
	carriedFrom?: CalDate;
	/** A payday update already answered this payment; what it left unpaid is in the next one. */
	answered?: true;
};

/** What `planPaychecks` reads for parts and carries: the inputs, or a walk already made. */
export type PlanCarryInput = {
	paidParts?: readonly PaidPart[];
	carryAnswers?: readonly CarryAnswer[];
	ledger?: Ledger;
	/** The day the walk's search starts from; defaults to `from`. */
	today?: CalDate;
};

/** An unpaid amount that no listed paycheck shows inside a payment: held back now, on its own. */
export type OwedNow = {
	itemId: string;
	name: string;
	kind: ItemKind;
	amount: Minor;
	carriedFrom: CalDate;
	/** True when a whole mark made before the answer paid the payment itself, not this carry. */
	apart: boolean;
};

export type Paycheck = {
	payday: CalDate;
	/** The next payday; the paycheck covers `(payday, ends]`, like `periodFor`. */
	ends: CalDate;
	/** The pay that lands on the payday. */
	pay: Minor;
	/** Each regular pay landing on the payday, whose amounts add up to `pay`. */
	pays: Occurrence[];
	/** The bills and loan payments dated in `(payday, ends]`, in date order, paid early ones included. */
	covers: CoverLine[];
	/** What the paycheck holds back: `covers` without the ones paid early. */
	coversTotal: Minor;
	/** The part of `covers` paid early, not held back. */
	paidEarlyTotal: Minor;
	/** The shares of yearly and quarterly bills falling on this payday. */
	setAsides: SetAsideShare[];
	setAsideTotal: Minor;
	/** `pay` less what it covers and sets aside. Negative when it cannot cover them. */
	left: Minor;
	short: boolean;
	/** How much is missing, as a positive amount; zero when the paycheck covers everything. */
	shortBy: Minor;
	/** How many paydays the month of this payday has. */
	paydaysInMonth: number;
	/** Which payday of its month this one is: 1, 2 or 3. */
	nthInMonth: number;
	/**
	 * True when the month has three paydays, the extra paycheck being the third. Only for a main pay
	 * that repeats every 14 days: never twice a month or monthly, or a month holding a switch.
	 */
	thirdPaycheckMonth: boolean;
};

function paydaysInMonthOf(
	items: readonly Item[],
	overrides: readonly Override[],
	payday: CalDate
): { count: number; nth: number; every14: boolean } {
	const { y, m } = dateParts(payday);
	const from = calDate(y, m, 1);
	const to = calDate(y, m, lastDayOfMonth(y, m));
	const list = paydays(items, overrides, from, to);
	// Every pay landing in the month repeats every 14 days (not twice a month, monthly or a switch).
	const rules = new Map(primaryPay(items).map((i) => [i.id, i.rule.kind]));
	const every14 = expand(primaryPay(items), overrides, from, to).every(
		(o) => rules.get(o.itemId) === 'every14'
	);
	return { count: list.length, nth: list.indexOf(payday) + 1, every14 };
}

/**
 * The share of every quarterly and yearly bill that this payday sets aside. Same split as
 * `safeToSpend`: a bill's amount is divided evenly over the paydays of its cycle (the remainder
 * going to the earliest) and each payday holds its share. A bill that falls inside the paycheck's
 * own span is not a share: it is in `covers` in full, as `safeToSpend` reserves it in full.
 */
function sharesOn(
	items: readonly Item[],
	overrides: readonly Override[],
	payday: CalDate,
	ends: CalDate,
	early: ReadonlySet<string>
): SetAsideShare[] {
	const out: SetAsideShare[] = [];
	for (const item of items) {
		// Bills and loan payments alike (ADR-0009, amended 2026-12-07): a bill linked to a loan
		// becomes a loan payment, and is still saved for ahead.
		if (item.kind === 'income') continue;
		if (item.rule.kind !== 'quarterly' && item.rule.kind !== 'yearly') continue;

		const due = expand(
			[item],
			overrides,
			addDays(payday, 1),
			addDays(payday, CYCLE_SEARCH_DAYS)
		)[0];
		if (!due || due.date <= ends) continue;
		// Paid early: no payday keeps saving for it.
		if (early.has(earlyKey(due.itemId, due.originalDate))) continue;

		const previous = expand(
			[item],
			overrides,
			addDays(due.date, -CYCLE_SEARCH_DAYS),
			addDays(due.date, -1)
		).at(-1);
		const cycleStart = previous && previous.date > item.startsOn ? previous.date : item.startsOn;
		const cyclePaydays = paydays(items, overrides, cycleStart, addDays(due.date, -1));
		const at = cyclePaydays.indexOf(payday);
		if (at < 0) continue;

		out.push({
			itemId: item.id,
			name: item.name,
			share: splitEvenly(due.amount, cyclePaydays.length)[at],
			dueDate: due.date,
			amount: due.amount
		});
	}
	return out.sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0));
}

/**
 * The next `count` paychecks, from the first payday on or after `from`. Each is laid out with what
 * it must cover (the same `(payday_i, payday_i+1]` rule as `periodFor`), what it sets aside, and
 * what is left. A paycheck with no payday after it has no span to cover, so it is not listed.
 * Other income than the regular pay is not counted: conservative, like the safe-to-spend number.
 */
export function planPaychecks(
	items: readonly Item[],
	overrides: readonly Override[],
	from: CalDate,
	count: number,
	/** The paid marks standing now; one made before its due date is an early payment (ADR-0020). */
	paidMarks: readonly PaidMark[] = [],
	/** Parts paid early and payday-update answers (ADR-0034): see `PlanCarryInput`. */
	carry: PlanCarryInput = {}
): Paycheck[] {
	if (!Number.isInteger(count) || count < 1) return [];
	const horizon = addDays(from, (count + 1) * longestPaydayGap(items) + SLACK_DAYS);
	const list = paydays(items, overrides, from, horizon).slice(0, count + 1);

	const pays = expand(primaryPay(items), overrides, from, horizon);

	const answers = carry.carryAnswers ?? [];
	const walk =
		carry.ledger ??
		walkLedger({
			items,
			overrides,
			today: carry.today ?? horizon,
			paidParts: carry.paidParts,
			paidMarks,
			carryAnswers: answers
		});
	// A payday-update answer outranks a mark, as it does in the number.
	const answered = new Set(answers.map((a) => earlyKey(a.itemId, a.originalDate)));
	const early = earlyPayments(
		items,
		overrides,
		paidMarks,
		answered.size > 0 ? answered : undefined
	);
	const earlyKeys = new Set(
		early.map((e) => earlyKey(e.occurrence.itemId, e.occurrence.originalDate))
	);
	const earlyOn = new Map(
		early.map((e) => [earlyKey(e.occurrence.itemId, e.occurrence.originalDate), e.paidOn])
	);
	const earlyElsewhere = new Set(
		early
			.filter((e) => e.elsewhere)
			.map((e) => earlyKey(e.occurrence.itemId, e.occurrence.originalDate))
	);

	const out: Paycheck[] = [];
	for (let i = 0; i + 1 < list.length && out.length < count; i++) {
		const payday = list[i];
		const ends = list[i + 1];
		const markPaid = new Map<CoverLine, Minor>();
		const covers: CoverLine[] = expand(items, overrides, addDays(payday, 1), ends)
			.filter((o) => o.kind !== 'income')
			.map((o): CoverLine => {
				const key = earlyKey(o.itemId, o.originalDate);
				const entry = walk.entries.get(key);
				if (earlyKeys.has(key)) {
					const line: CoverLine = {
						...o,
						paidEarly: true as const,
						paidOn: earlyOn.get(key),
						...(earlyElsewhere.has(key) ? { elsewhere: true as const } : {})
					};
					// A mark that paid the carry too says so, and counts what it paid; one made before the
					// answer paid only the payment, and its carry is in `owedNow`.
					if (entry && !entry.carryApart) {
						markPaid.set(line, minor(entry.partsTotal + entry.markPays));
						if (entry.partsTotal > 0) line.paidSoFar = entry.partsTotal;
						if (entry.carriedIn > 0 && entry.carriedFrom) {
							line.carriedIn = entry.carriedIn;
							line.carriedFrom = entry.carriedFrom;
						}
					}
					return line;
				}
				if (!entry) return o;
				if (entry.settledBy === 'answer') {
					return { ...o, left: minor(0), answered: true as const };
				}
				if (entry.carriedIn === 0 && entry.partsTotal === 0) return o;
				const shown = {
					full: o.amount,
					...(entry.partsTotal > 0 ? { paidSoFar: entry.partsTotal } : {}),
					...(entry.carriedIn > 0 && entry.carriedFrom
						? { carriedIn: entry.carriedIn, carriedFrom: entry.carriedFrom }
						: {})
				};
				if (entry.left === 0) {
					// Parts paid it all: the line stays, paid early, no longer held back.
					const last = entry.parts.reduce(
						(a, p) => (p.paidOn > a ? p.paidOn : a),
						entry.parts[0].paidOn
					);
					return { ...o, ...shown, left: minor(0), paidEarly: true as const, paidOn: last };
				}
				return { ...o, ...shown, amount: entry.left, left: entry.left };
			});
		const setAsides = sharesOn(items, overrides, payday, ends, earlyKeys);
		const landing = pays.filter((o) => o.date === payday);
		const pay = sum(landing.map((o) => o.amount));
		const coversTotal = sum(covers.filter((o) => !o.paidEarly && !o.answered).map((o) => o.amount));
		const paidEarlyTotal = sum([
			...covers
				.filter((o) => o.paidEarly && o.left === undefined)
				.map((o) => markPaid.get(o) ?? o.amount),
			// A line parts paid in full counts at what the parts paid on it, a part-paid one likewise.
			...covers
				.filter((o) => o.paidSoFar !== undefined && !markPaid.has(o))
				.map((o) => o.paidSoFar as Minor)
		]);
		const setAsideTotal = sum(setAsides.map((s) => s.share));
		const left = sub(sub(pay, coversTotal), setAsideTotal);
		const month = paydaysInMonthOf(items, overrides, payday);
		out.push({
			payday,
			ends,
			pay,
			pays: landing,
			covers,
			coversTotal,
			paidEarlyTotal,
			setAsides,
			setAsideTotal,
			left,
			short: left < 0,
			shortBy: left < 0 ? minor(-left) : minor(0),
			paydaysInMonth: month.count,
			nthInMonth: month.nth,
			thirdPaycheckMonth: month.count >= 3 && month.every14
		});
	}
	return out;
}

/**
 * The unpaid amounts the listed paychecks do not show inside a payment (ADR-0034): a carry with no
 * next payment, one a whole mark made before its answer left apart, and one resting in a payment
 * before the first payday or after the last paycheck. They are held back now (the number does), but
 * belong to no paycheck's totals. In date order of where they came from.
 */
export function owedNow(
	paychecks: readonly Paycheck[],
	walk: Ledger,
	items: readonly Item[] = []
): OwedNow[] {
	const shown = new Set<string>();
	for (const p of paychecks) {
		for (const c of p.covers) {
			if (!c.paidEarly) shown.add(earlyKey(c.itemId, c.originalDate));
		}
	}
	const out: OwedNow[] = [];
	for (const e of walk.entries.values()) {
		if (!e.rests || e.carryLeft === 0 || !e.carriedFrom) continue;
		if (shown.has(earlyKey(e.occurrence.itemId, e.occurrence.originalDate)) && !e.carryApart)
			continue;
		out.push({
			itemId: e.occurrence.itemId,
			name: e.occurrence.name,
			kind: e.occurrence.kind,
			amount: e.carryLeft,
			carriedFrom: e.carriedFrom,
			apart: e.carryApart
		});
	}
	for (const o of walk.owedAlone) {
		const kind = items.find((i) => i.id === o.itemId)?.kind;
		out.push({
			itemId: o.itemId,
			name: o.name,
			kind: kind && kind !== 'income' ? kind : 'bill',
			amount: o.amount,
			carriedFrom: o.from,
			apart: false
		});
	}
	return out.sort((a, b) =>
		a.carriedFrom < b.carriedFrom ? -1 : a.carriedFrom > b.carriedFrom ? 1 : 0
	);
}
