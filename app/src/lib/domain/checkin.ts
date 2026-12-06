/**
 * The arithmetic of a payday check-in. Pure: the data layer feeds it what was entered.
 *
 *   expected = the last known balance + the pay that landed since - the payments that went out
 *   spent    = expected - actual
 *
 * "Spent" is a difference, so it can be negative: more arrived than was counted (a refund, a late
 * paycheck bigger than scheduled). It is shown as it is, never clamped to zero.
 */
import { addDays, type CalDate } from './dates.ts';
import { ledger, type CarrySource } from './carry.ts';
import { add, minor, sub, sum, type Minor } from './money.ts';
import { earlyKey, earlyPayments, markCounts } from './safeToSpend.ts';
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

/** The last known balance and the day it was true: the last check-in, or setup. */
export type Base = { amount: Minor; asOf: CalDate };

/** Pay scheduled in `(since, today]`: what the check-in expects to have landed. */
export function incomeDueSince(
	items: readonly Item[],
	overrides: readonly Override[],
	since: CalDate,
	today: CalDate
): Occurrence[] {
	return expand(items, overrides, addDays(since, 1), today).filter((o) => o.kind === 'income');
}

/** Bills and loan payments scheduled in `(since, today]`: what the check-in asks about. */
export function paymentsDueSince(
	items: readonly Item[],
	overrides: readonly Override[],
	since: CalDate,
	today: CalDate
): Occurrence[] {
	return expand(items, overrides, addDays(since, 1), today).filter((o) => o.kind !== 'income');
}

/** A payment paid early, as a payday update sees it (ADR-0020, owner's answer Q2). */
export type PaidEarlyLine = {
	occurrence: Occurrence;
	/** The day it was paid, for "Paid early on <date>". */
	paidOn: CalDate;
	/** True when its due date is in `(since, today]`: it is a line of this update, shown already answered. */
	inWindow: boolean;
	/** True when the money left after the last balance, so it comes off the expected balance. */
	subtract: boolean;
	/** Paid from somewhere else than the account: settled, never subtracted (ADR-0020, 2026-12-07). */
	elsewhere?: true;
};

/**
 * A payment the update asks about. When parts or a carry touch it, `amount` is what is left to pay
 * (after the parts, the carry in included): exactly the `asked` the answer is stored with. `full` is
 * the payment's own amount, `paidSoFar` what parts paid, `carriedIn` and `carriedFrom` the unpaid
 * amount that came from an earlier payment and the original date of the earliest (ADR-0034).
 */
export type AskedLine = Occurrence & {
	full?: Minor;
	paidSoFar?: Minor;
	carriedIn?: Minor;
	carriedFrom?: CalDate;
};

/** One part paid early, listed like a `PaidEarlyLine`; `occurrence.amount` is the part. */
export type PartLine = {
	occurrence: Occurrence;
	partId: string;
	paidOn: CalDate;
	inWindow: boolean;
	subtract: boolean;
	elsewhere?: true;
};

/** An unpaid amount held back on a line of its own, for the update to ask about. */
export type HeldCarry = {
	itemId: string;
	name: string;
	kind: ItemKind;
	amount: Minor;
	/** The original date of the earliest unpaid payment it came from. */
	carriedFrom: CalDate;
	/**
	 * The payment whose answer last carried it on. A later update settles the carry by answering that
	 * payment again with the same `asked` and `paid` = the old `paid` plus what is paid now: the last
	 * answer for a payment wins, and what is still unpaid carries on as before.
	 */
	source: CarrySource;
};

/**
 * Splits a payday update's payments. `asked` is `paymentsDueSince` less every payment paid early
 * and due in the window: those need no answer (paid early on or before `since`, the balance holds it,
 * so it is not subtracted again; paid inside the window, it is subtracted). `paidEarly` lists them,
 * plus any paid early inside `(since, today]` but due later, which are subtracted too (that money has
 * left). `subtracted` is what to add to `paid` for `expectedBalance`. A payment in `missed` ("did not
 * go out") is not early: it is asked and reserved as ever. `sinceReadAt` is when the last balance
 * was read (ISO), for a mark made on `since` itself, as `markCounts` explains.
 */
export function paymentsSince(input: {
	items: readonly Item[];
	overrides: readonly Override[];
	since: CalDate;
	today: CalDate;
	marks?: readonly PaidMark[];
	sinceReadAt?: string | null;
	/**
	 * When this update's own balance was read (ISO). A payment paid early on `today` after that moment
	 * is not in the balance and is not subtracted here: the next update takes it off, through its
	 * `sinceReadAt`.
	 */
	todayReadAt?: string | null;
	missed?: ReadonlySet<string>;
	/** Parts paid early (ADR-0034); each is listed and subtracted by the rules of a whole early payment. */
	paidParts?: readonly PaidPart[];
	/** Answers given from Phase 14 on: what they left unpaid is asked with the next payment. */
	carryAnswers?: readonly CarryAnswer[];
}): {
	asked: AskedLine[];
	paidEarly: PaidEarlyLine[];
	subtracted: Occurrence[];
	/** The parts that are in this update (empty without parts). */
	parts: PartLine[];
	/** Unpaid amounts on a line of their own: owed alone, apart, or in a payment not asked (empty without answers). */
	carries: HeldCarry[];
} {
	const { items, overrides, since, today } = input;
	const due = paymentsDueSince(items, overrides, since, today);
	const answers = input.carryAnswers ?? [];
	const walk = ledger({
		items,
		overrides,
		today,
		paidParts: (input.paidParts ?? []).filter((p) => p.paidOn <= today),
		paidMarks: input.marks,
		carryAnswers: answers,
		missed: input.missed
	});
	// A payday-update answer outranks a mark, as "did not go out" does.
	const settled =
		answers.length === 0
			? input.missed
			: new Set([
					...(input.missed ?? []),
					...answers.map((a) => earlyKey(a.itemId, a.originalDate))
				]);
	const paidEarly: PaidEarlyLine[] = [];
	const early = new Set<string>();
	for (const e of earlyPayments(items, overrides, input.marks ?? [], settled)) {
		if (e.paidOn > today) continue;
		const inWindow = e.occurrence.date > since && e.occurrence.date <= today;
		const afterThisRead =
			e.paidOn === today && input.todayReadAt != null && e.markedAt > input.todayReadAt;
		// Paid from somewhere else: settled, and never subtracted from what the account should hold.
		const subtract = !e.elsewhere && markCounts(e, since, input.sinceReadAt) && !afterThisRead;
		if (!inWindow && !subtract) continue;
		if (inWindow) early.add(earlyKey(e.occurrence.itemId, e.occurrence.originalDate));
		// A whole mark pays what is left after parts (and not a carry it came before).
		const entry = walk.entries.get(earlyKey(e.occurrence.itemId, e.occurrence.originalDate));
		const occurrence =
			entry && entry.markPays !== e.occurrence.amount
				? { ...e.occurrence, amount: entry.markPays }
				: e.occurrence;
		paidEarly.push({
			occurrence,
			paidOn: e.paidOn,
			inWindow,
			subtract,
			...(e.elsewhere ? { elsewhere: true as const } : {})
		});
	}

	const parts: PartLine[] = [];
	for (const entry of walk.entries.values()) {
		const o = entry.occurrence;
		const inWindow = o.date > since && o.date <= today;
		for (const p of entry.parts) {
			const afterThisRead =
				p.paidOn === today && input.todayReadAt != null && p.markedAt > input.todayReadAt;
			const subtract = !p.elsewhere && markCounts(p, since, input.sinceReadAt) && !afterThisRead;
			if (!inWindow && !subtract) continue;
			parts.push({
				occurrence: { ...o, amount: p.amount },
				partId: p.id,
				paidOn: p.paidOn,
				inWindow,
				subtract,
				...(p.elsewhere ? { elsewhere: true as const } : {})
			});
		}
	}
	parts.sort(
		(a, b) =>
			(a.occurrence.date < b.occurrence.date
				? -1
				: a.occurrence.date > b.occurrence.date
					? 1
					: 0) || (a.paidOn < b.paidOn ? -1 : a.paidOn > b.paidOn ? 1 : 0)
	);

	// What to ask on each payment: what is left after parts, the carry in included.
	const asked: AskedLine[] = [];
	for (const o of due) {
		const key = earlyKey(o.itemId, o.originalDate);
		if (early.has(key)) continue;
		const entry = walk.entries.get(key);
		if (!entry || (entry.carriedIn === 0 && entry.partsTotal === 0 && entry.paidLater === 0)) {
			asked.push(o);
			continue;
		}
		// An answered payment is asked again, at what was unpaid before its answer.
		const answeredAgain = entry.settledBy === 'answer';
		if (entry.left === 0 && !answeredAgain) continue;
		// What later updates paid on the unpaid line the answer left comes off what is asked again.
		const amount = answeredAgain ? Math.max(0, entry.unpaid - entry.paidLater) : entry.left;
		if (answeredAgain && amount === 0) continue;
		asked.push({
			...o,
			amount: minor(amount),
			full: o.amount,
			...(entry.partsTotal > 0 ? { paidSoFar: entry.partsTotal } : {}),
			...(entry.carriedIn > 0 && entry.carriedFrom
				? { carriedIn: entry.carriedIn, carriedFrom: entry.carriedFrom }
				: {})
		});
	}

	// Unpaid amounts that are not inside an asked payment: the update asks about them on their own.
	const askedKeys = new Set(asked.map((o) => earlyKey(o.itemId, o.originalDate)));
	const carries: HeldCarry[] = [];
	for (const e of walk.entries.values()) {
		const o = e.occurrence;
		if (!e.rests || e.carryLeft === 0 || !e.carriedFrom || !e.carrySource) continue;
		if (askedKeys.has(earlyKey(o.itemId, o.originalDate)) && !e.carryApart) continue;
		carries.push({
			itemId: o.itemId,
			name: o.name,
			kind: o.kind,
			amount: e.carryLeft,
			carriedFrom: e.carriedFrom,
			source: e.carrySource
		});
	}
	for (const owed of walk.owedAlone) {
		const kind = items.find((i) => i.id === owed.itemId)?.kind;
		if (!kind || kind === 'income') continue;
		carries.push({
			itemId: owed.itemId,
			name: owed.name,
			kind,
			amount: owed.amount,
			carriedFrom: owed.from,
			source: owed.source
		});
	}
	carries.sort((a, b) =>
		a.carriedFrom < b.carriedFrom ? -1 : a.carriedFrom > b.carriedFrom ? 1 : 0
	);

	// What a later update paid on an unpaid line had left the account by that update's day. When this
	// update's balance is older than that day, the money left inside this window: it comes off what the
	// account should hold, as a part paid early does. It already lowered what is asked above, so it is
	// never asked for again (a balance entered for an earlier day re-opens updates already made).
	const paidLaterHere: Occurrence[] = [];
	for (const a of answers) {
		const amount = (a.paidLaterOn ?? [])
			.filter((p) => p.on > since && p.on <= today)
			.reduce((n, p) => n + p.amount, 0);
		if (amount === 0) continue;
		const o = walk.entries.get(earlyKey(a.itemId, a.originalDate))?.occurrence;
		const item = items.find((i) => i.id === a.itemId);
		if (o) paidLaterHere.push({ ...o, amount: minor(amount) });
		else if (item && item.kind !== 'income') {
			paidLaterHere.push({
				itemId: a.itemId,
				kind: item.kind,
				name: item.name,
				date: a.originalDate,
				amount: minor(amount),
				originalDate: a.originalDate
			});
		}
	}

	return {
		asked,
		paidEarly,
		subtracted: [
			...paidEarly.filter((l) => l.subtract).map((l) => l.occurrence),
			...parts.filter((l) => l.subtract).map((l) => l.occurrence),
			...paidLaterHere
		],
		parts,
		carries
	};
}

/**
 * What the account should hold: the base, plus the pay that landed, less the payments confirmed
 * paid. A payment marked missed is not in `paid`: its money is still in the account.
 */
export function expectedBalance(input: {
	base: Base;
	payLanded: Minor;
	paid: readonly { amount: Minor }[];
}): Minor {
	return sub(add(input.base.amount, input.payLanded), sum(input.paid.map((p) => p.amount)));
}

/** Spending since the last check-in: expected minus actual. Negative when more is there than expected. */
export function spentSince(expected: Minor, actual: Minor): Minor {
	return sub(expected, actual);
}
