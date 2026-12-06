/**
 * The walk over each bill's and loan's occurrences that the number, the plan, the payday update and
 * the paycheck list all read (ADR-0034), so an unpaid amount is counted exactly once everywhere.
 *
 * For one item, in date order, with a running carry `c` that starts at 0:
 * - What is due is the occurrence's amount plus `c`.
 * - Early parts count only when made before the due date (like marks), cut so they never add up to
 *   more than is due. They pay the carry first.
 * - A payday-update answer (`CarryAnswer`) settles the occurrence: `due - parts - paid` goes on to the
 *   item's next occurrence (a skipped one is not an occurrence, so it passes the carry on).
 * - Otherwise a whole early mark settles it: the rest is paid, nothing goes on.
 * - Otherwise it is where the carry rests: the walk stops carrying there.
 * - A carry with no next occurrence is owed alone.
 *
 * Pure: no database, no clock. With no parts and no answers nothing is walked.
 */
import { addDays, maxDate, type CalDate } from './dates.ts';
import { minor, type Minor } from './money.ts';
import {
	expand,
	type CarryAnswer,
	type Item,
	type Occurrence,
	type Override,
	type PaidMark,
	type PaidPart
} from './schedule.ts';

/** How far past today (and past the latest part or answer) the walk looks for a next payment. */
export const CARRY_SEARCH_DAYS = 400;

/** How far before the earliest part or answer to look, so a payment moved earlier is still found. */
const LOOK_BACK_DAYS = 62;

/** `itemId|originalDate`: the same key `earlyKey` in safeToSpend.ts makes. */
export function carryKey(itemId: string, originalDate: CalDate): string {
	return `${itemId}|${originalDate}`;
}

/** A part as paid: all of it left the account, even when it overshoots what is due. */
export type CountedPart = {
	id: string;
	amount: Minor;
	paidOn: CalDate;
	markedAt: string;
	/** Paid from somewhere else (see `PaidPart`). */
	elsewhere?: true;
};

export type LedgerEntry = {
	occurrence: Occurrence;
	/** What carried into this payment, and the original date of the earliest unpaid payment it came from. */
	carriedIn: Minor;
	carriedFrom: CalDate | null;
	/** The answer whose carry out put the carry in here (the latest one in a chain); null without a carry. */
	carrySource: CarrySource | null;
	/** The parts that count, in the order they were made, and what they add up to. */
	parts: CountedPart[];
	partsTotal: Minor;
	/** Of what is still unpaid before any answer or whole mark: the carry's share, then the payment's own. */
	carryLeft: Minor;
	ownLeft: Minor;
	/** `carryLeft + ownLeft`: what a whole mark would pay. */
	unpaid: Minor;
	/** What is still to pay: `unpaid`, or 0 once an answer or a whole early mark has settled it. */
	left: Minor;
	settledBy: 'answer' | 'mark' | null;
	/** What goes on to the item's next payment from here (0 unless an answer left something unpaid). */
	carryOut: Minor;
	/** Nothing settled it and a carry came in: the carry rests here. */
	rests: boolean;
	/**
	 * A whole mark made before the answer that created the carry paid only the payment's own part:
	 * the carry stays held on its own line, even when this payment is inside the window.
	 */
	carryApart: boolean;
	/** What a whole early mark on this payment pays: `unpaid`, or only `ownLeft` when `carryApart`. */
	markPays: Minor;
	/** What the payday-update answer says was paid (0 without one). */
	answerPaid: Minor;
	/** What later updates paid toward what the answer left unpaid (0 without one). */
	paidLater: Minor;
};

/**
 * The answer whose carry out made a carry: the payment it was given on, when, and what it asked and
 * was paid. Answering that payment again, with the same `asked` and `paid` raised by what is paid
 * now, settles the carry (the last answer for a payment wins).
 */
export type CarrySource = {
	itemId: string;
	originalDate: CalDate;
	answeredAt: string;
	asked: Minor;
	paid: Minor;
};

/** An unpaid amount with no payment left to carry into: held back as still owed. */
export type OwedAlone = {
	itemId: string;
	name: string;
	amount: Minor;
	from: CalDate;
	/** The latest answer in the chain that carried it, so a later answer on that payment can settle it. */
	source: CarrySource;
};

export type Ledger = {
	/** An entry for each payment with a part, a carry in or an answer, by `carryKey`. */
	entries: Map<string, LedgerEntry>;
	owedAlone: OwedAlone[];
};

export type LedgerInput = {
	items: readonly Item[];
	overrides: readonly Override[];
	today: CalDate;
	paidParts?: readonly PaidPart[];
	paidMarks?: readonly PaidMark[];
	carryAnswers?: readonly CarryAnswer[];
	/** Old "did not go out" answers: a whole mark on these does not settle them (as `earlyPayments`). */
	missed?: ReadonlySet<string>;
};

export function entryFor(
	ledger: Ledger,
	itemId: string,
	originalDate: CalDate
): LedgerEntry | undefined {
	return ledger.entries.get(carryKey(itemId, originalDate));
}

/** What is still to pay on an occurrence: its walk's `left`, or its own amount when nothing touches it. */
export function leftOn(ledger: Ledger, occurrence: Occurrence): Minor {
	const entry = entryFor(ledger, occurrence.itemId, occurrence.originalDate);
	return entry ? entry.left : occurrence.amount;
}

/**
 * Whether instant `a` is strictly before `b`: parsed, so `...:00Z` and `...:00.000Z` agree. An
 * instant that does not parse counts as before, which errs low.
 */
function isBefore(a: string, b: string): boolean {
	const pa = Date.parse(a);
	const pb = Date.parse(b);
	return Number.isNaN(pa) || Number.isNaN(pb) || pa < pb;
}

/** The later of two instants; one that does not parse is the later, which errs low. */
function laterOf(a: string, b: string): string {
	const pa = Date.parse(a);
	const pb = Date.parse(b);
	if (Number.isNaN(pa)) return a;
	if (Number.isNaN(pb)) return b;
	return pb > pa ? b : a;
}

const byMarkedAt = (a: PaidPart, b: PaidPart) =>
	a.markedAt < b.markedAt
		? -1
		: a.markedAt > b.markedAt
			? 1
			: a.id < b.id
				? -1
				: a.id > b.id
					? 1
					: 0;

export function ledger(input: LedgerInput): Ledger {
	const { items, overrides, today } = input;
	const parts = input.paidParts ?? [];
	const answers = input.carryAnswers ?? [];
	const out: Ledger = { entries: new Map(), owedAlone: [] };
	if (parts.length === 0 && answers.length === 0) return out;

	const partsByKey = new Map<string, PaidPart[]>();
	const answerByKey = new Map<string, CarryAnswer>();
	// Per item, once: the payments something stands on, by key.
	const dataByItem = new Map<string, Map<string, CalDate>>();
	const first = new Map<string, CalDate>();
	const last = new Map<string, CalDate>();
	const note = (itemId: string, key: string, date: CalDate) => {
		const lo = first.get(itemId);
		if (!lo || date < lo) first.set(itemId, date);
		const hi = last.get(itemId);
		if (!hi || date > hi) last.set(itemId, date);
		const keys = dataByItem.get(itemId);
		if (keys) keys.set(key, date);
		else dataByItem.set(itemId, new Map([[key, date]]));
	};
	for (const p of parts) {
		const key = carryKey(p.itemId, p.originalDate);
		const list = partsByKey.get(key);
		if (list) list.push(p);
		else partsByKey.set(key, [p]);
		note(p.itemId, key, p.originalDate);
	}
	for (const a of answers) {
		// The last answer for a payment wins.
		const key = carryKey(a.itemId, a.originalDate);
		answerByKey.set(key, a);
		note(a.itemId, key, a.originalDate);
	}

	const latestMark = new Map<string, PaidMark>();
	for (const m of input.paidMarks ?? []) {
		const key = carryKey(m.itemId, m.originalDate);
		const held = latestMark.get(key);
		if (!held || m.markedAt >= held.markedAt) latestMark.set(key, m);
	}

	for (const item of items) {
		if (item.kind === 'income') continue;
		const lo = first.get(item.id);
		const hi = last.get(item.id);
		const data = dataByItem.get(item.id);
		if (!lo || !hi || !data) continue;

		const horizon = addDays(maxDate(today, hi), CARRY_SEARCH_DAYS);
		const found = expand([item], overrides, addDays(lo, -LOOK_BACK_DAYS), horizon);
		// A payment something stands on that no longer exists (skipped, moved out, or past the item's
		// end after it was answered or part-paid) is still walked where it was: an answer's unpaid
		// amount is not lost, and parts still pay the carry resting there and still left the account.
		const have = new Set(found.map((o) => carryKey(o.itemId, o.originalDate)));
		const ghosts = new Set<string>();
		const occurrences = [...found];
		for (const [key, originalDate] of data) {
			if (have.has(key)) continue;
			ghosts.add(key);
			occurrences.push({
				itemId: item.id,
				kind: item.kind,
				name: item.name,
				date: originalDate,
				amount: answerByKey.get(key)?.asked ?? minor(0),
				originalDate
			});
		}
		if (ghosts.size > 0) {
			occurrences.sort(
				(x, y) =>
					(x.date < y.date ? -1 : x.date > y.date ? 1 : 0) ||
					(x.originalDate < y.originalDate ? -1 : x.originalDate > y.originalDate ? 1 : 0)
			);
		}

		let carry = 0;
		let from: CalDate | null = null;
		// When the answer that made the carry was given.
		let carryAt: string | null = null;
		let source: CarrySource | null = null;
		for (const o of occurrences) {
			const key = carryKey(o.itemId, o.originalDate);
			const ghost = ghosts.has(key);
			const answer = answerByKey.get(key);
			const eligible = [...(partsByKey.get(key) ?? [])]
				.sort(byMarkedAt)
				.filter((p) => p.paidOn < o.date);
			// A vanished payment with an answer is due what the form asked (the amount left after its
			// parts) plus what its parts paid, or the carry if that is more; without an answer, nothing.
			const own = ghost
				? answer
					? Math.max(o.amount + eligible.reduce((n, p) => n + p.amount, 0), carry) - carry
					: Math.max(o.amount, carry) - carry
				: o.amount;
			const due = own + carry;

			// Parts count before the due date, in the order made. All of each came off the account;
			// only what they add up to counts toward what is left. A part made before the answer that
			// made the carry was aimed at the payment's own amount, so it pays that; one made after
			// pays the carry first.
			const counted: CountedPart[] = [];
			let paidBefore = 0;
			let paidAfter = 0;
			for (const p of eligible) {
				counted.push({
					id: p.id,
					amount: p.amount,
					paidOn: p.paidOn,
					markedAt: p.markedAt,
					...(p.elsewhere ? { elsewhere: true as const } : {})
				});
				if (carry > 0 && carryAt !== null && isBefore(p.markedAt, carryAt)) {
					paidBefore += Math.max(0, Math.min(p.amount, own - paidBefore));
				} else {
					paidAfter += Math.max(0, Math.min(p.amount, due - paidBefore - paidAfter));
				}
			}
			const paidParts = paidBefore + paidAfter;
			const vanishedParts = ghost && !answer;
			if (vanishedParts && counted.length === 0) continue;

			// What came after the answer pays the carry first.
			const carryLeft = Math.max(0, carry - paidAfter);
			const ownLeft = Math.max(0, own - paidBefore - Math.max(0, paidAfter - carry));
			const unpaid = carryLeft + ownLeft;

			const mark = latestMark.get(key);
			const markSettles =
				!answer && !ghost && mark !== undefined && !input.missed?.has(key) && mark.paidOn < o.date;
			// A mark made before the answer that made the carry could not have paid it.
			const carryApart =
				markSettles && carry > 0 && carryAt !== null && isBefore(mark.markedAt, carryAt);

			if (carry > 0 || counted.length > 0 || answer) {
				const settledBy = answer ? 'answer' : markSettles ? 'mark' : null;
				// What later updates paid toward what the answer left unpaid lowers what it carries on.
				const paidLater = answer?.paidLater ?? 0;
				const carryOut = answer ? Math.max(0, due - paidParts - answer.paid - paidLater) : 0;
				out.entries.set(key, {
					occurrence: ghost ? { ...o, amount: minor(own) } : o,
					carriedIn: minor(carry),
					carriedFrom: carry > 0 ? from : null,
					carrySource: carry > 0 ? source : null,
					parts: counted,
					partsTotal: minor(paidParts),
					carryLeft: minor(carryLeft),
					ownLeft: minor(ownLeft),
					unpaid: minor(unpaid),
					left: minor(vanishedParts ? 0 : carryApart ? carryLeft : settledBy ? 0 : unpaid),
					settledBy,
					carryOut: minor(carryOut),
					rests: !vanishedParts && (settledBy === null || carryApart) && carry > 0,
					carryApart,
					markPays: minor(carryApart ? Math.max(0, own - paidBefore) : unpaid),
					answerPaid: answer ? answer.paid : minor(0),
					paidLater: minor(paidLater)
				});
				if (answer) {
					// The older carry is paid first, so its date stays while any of it is unpaid.
					const olderLeft = Math.max(0, carry - paidAfter - answer.paid - paidLater);
					from = carryOut > 0 ? (olderLeft > 0 ? from : o.originalDate) : null;
					// Every answer feeding the carry counts: the latest one decides what a mark could have paid.
					carryAt =
						carryOut > 0
							? carry > 0 && carryAt !== null
								? laterOf(carryAt, answer.answeredAt)
								: answer.answeredAt
							: null;
					source =
						carryOut > 0
							? {
									itemId: o.itemId,
									originalDate: o.originalDate,
									answeredAt: answer.answeredAt,
									asked: answer.asked,
									paid: answer.paid
								}
							: null;
					carry = carryOut;
					continue;
				}
				if (vanishedParts) {
					// The payment is gone: its parts pay the carry first and the rest goes on.
					carry = carryLeft;
					if (carry === 0) {
						from = null;
						carryAt = null;
						source = null;
					}
					continue;
				}
			}
			// Settled by a whole mark, or resting: either way the walk stops carrying here.
			carry = 0;
			from = null;
			carryAt = null;
			source = null;
		}

		if (carry > 0 && from && source) {
			out.owedAlone.push({ itemId: item.id, name: item.name, amount: minor(carry), from, source });
		}
	}
	return out;
}
