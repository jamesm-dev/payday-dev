import { addDays, maxDate, type CalDate } from './dates.ts';
import { add, neg, splitEvenly, sub, sum, minor, type Minor } from './money.ts';
import { nextPayday, paydays, previousPayday } from './periods.ts';
import { ledger, type CountedPart } from './carry.ts';
import {
	expand,
	type CarryAnswer,
	type Item,
	type Occurrence,
	type Override,
	type PaidMark,
	type PaidPart
} from './schedule.ts';

/** How far ahead and back to look for a yearly bill's next and previous due date. */
const CYCLE_SEARCH_DAYS = 400;

// ---- Early payments (ADR-0020) ----

/** One payment marked paid before its due date: the occurrence, the day and moment of the mark. */
export type EarlyPayment = {
	occurrence: Occurrence;
	paidOn: CalDate;
	markedAt: string;
	/** Paid from somewhere else (see `PaidMark`): paid, but never taken off the number. */
	elsewhere?: true;
};

/** `itemId|originalDate`: how an occurrence is named across marks, answers and the engine. */
export function earlyKey(itemId: string, originalDate: CalDate): string {
	return `${itemId}|${originalDate}`;
}

/**
 * The marks that are early payments: the occurrence still exists (not skipped, inside its item's
 * dates) and the mark was made on a day BEFORE its due date, the date after any change. A mark on or
 * after the due date is not early: it stays a label (SPECS decision 13). One per occurrence; if
 * there are several marks the latest wins. `missed` names occurrences a check-in answered "did not
 * go out": that answer outranks the mark, so they are not early. In date order.
 */
export function earlyPayments(
	items: readonly Item[],
	overrides: readonly Override[],
	marks: readonly PaidMark[],
	missed?: ReadonlySet<string>
): EarlyPayment[] {
	const latest = new Map<string, PaidMark>();
	for (const mark of marks) {
		const key = earlyKey(mark.itemId, mark.originalDate);
		const held = latest.get(key);
		if (!held || mark.markedAt >= held.markedAt) latest.set(key, mark);
	}
	const out: EarlyPayment[] = [];
	for (const [key, mark] of latest) {
		if (missed?.has(key)) continue;
		const item = items.find((i) => i.id === mark.itemId);
		if (!item) continue;
		const change = overrides.find(
			(o) => o.itemId === mark.itemId && o.originalDate === mark.originalDate
		);
		const due = change?.action === 'change' && change.date ? change.date : mark.originalDate;
		const occurrence = expand([item], overrides, due, due).find(
			(o) => o.originalDate === mark.originalDate
		);
		if (!occurrence || occurrence.kind === 'income') continue;
		if (mark.paidOn >= occurrence.date) continue;
		out.push({
			occurrence,
			paidOn: mark.paidOn,
			markedAt: mark.markedAt,
			...(mark.elsewhere ? { elsewhere: true as const } : {})
		});
	}
	return out.sort(
		(a, b) =>
			(a.occurrence.date < b.occurrence.date
				? -1
				: a.occurrence.date > b.occurrence.date
					? 1
					: 0) ||
			(a.occurrence.itemId < b.occurrence.itemId
				? -1
				: a.occurrence.itemId > b.occurrence.itemId
					? 1
					: 0) ||
			(a.occurrence.originalDate < b.occurrence.originalDate ? -1 : 1)
	);
}

/**
 * Whether a mark comes off the number, by the rule ADR-0012 gives a logged expense: its day is after
 * the balance's day, or on that day and it was made after the balance was read. Otherwise the
 * balance already holds the payment. `readAt` null or missing means the balance was read before the
 * mark, so a same-day mark counts: the number errs low.
 */
export function markCounts(
	mark: { paidOn: CalDate; markedAt: string },
	balanceAsOf: CalDate,
	readAt?: string | null
): boolean {
	if (mark.paidOn > balanceAsOf) return true;
	return mark.paidOn === balanceAsOf && (readAt == null || mark.markedAt > readAt);
}

/**
 * One part paid early, as it counts (ADR-0034): the occurrence it is on, and `amount`, which is less
 * than was paid only when parts overshoot what is due. `countsOff` is whether it comes off the number
 * (`markCounts`) or the balance already holds it.
 */
export type PartPayment = CountedPart & { occurrence: Occurrence; countsOff: boolean };

/**
 * A reserved line. A plain `Occurrence` unless a part or a carry touches it (then `amount` is what is
 * LEFT, and the rest says how to write it: "7,500 left of 15,000", "15,000 + 7,500 unpaid from
 * before"), or it is a carry held back on a line of its own (`carry`: `amount` is what is unpaid,
 * `date` and `originalDate` are `carriedFrom`).
 */
export type Reserved = Occurrence & {
	/** The payment's own amount, when parts or a carry change what is left. */
	full?: Minor;
	/** What came in from earlier payments, and the original date of the earliest of them. */
	carriedIn?: Minor;
	carriedFrom?: CalDate;
	/** What parts paid early have already taken off this payment's own amount and carry. */
	paidSoFar?: Minor;
	/** An unpaid amount held back on its own line, not inside a payment. */
	carry?: true;
};

export type SetAside = {
	itemId: string;
	name: string;
	/** What has been put aside so far, from the paydays up to and including today. */
	held: Minor;
	dueDate: CalDate;
	/** The full amount of the bill. */
	amount: Minor;
};

/**
 * Why there is a shortfall. `due`: reserved payments are not covered (see `uncovered`). Otherwise
 * nothing reserved is uncovered and the money is gone before them: `logged` is logged spending that
 * still counts, `held` is yearly and quarterly set-asides, `both` is the two together, and
 * `balance` is a balance already below zero with neither. `early` is the same as `logged` when
 * payments paid early are at least the logged spending, and `earlyHeld` is `early` together with
 * what is held for yearly and quarterly bills.
 */
export type ShortfallCause = 'due' | 'logged' | 'held' | 'both' | 'balance' | 'early' | 'earlyHeld';

export type Shortfall = {
	/** How much is missing, as a positive amount. */
	short: Minor;
	/**
	 * What the balance and income could cover once set-asides and logged spending are taken out,
	 * before any reserved payment. Negative when those alone use it up.
	 */
	available: Minor;
	/** The reserved items, in date order, from the first one that cannot be covered onward. */
	uncovered: Occurrence[];
	cause: ShortfallCause;
};

export type SafeToSpend = {
	amount: Minor;
	nextPayday: CalDate;
	reserved: Reserved[];
	setAsides: SetAside[];
	incomeSinceBalance: Occurrence[];
	balanceIsStale: boolean;
	shortfall: Shortfall | null;
	/** Bills paid early that are no longer reserved or set aside, in date order (empty without marks). */
	paidEarly: EarlyPayment[];
	/**
	 * What of `paidEarly` and `partsPaid` came off the number because the balance does not hold it
	 * yet. A whole mark on a payment with parts counts only the rest.
	 */
	paidEarlyOff: Minor;
	/** Parts paid early (ADR-0034), in date order; empty without parts. */
	partsPaid: PartPayment[];
};

export type SafeToSpendInput = {
	items: readonly Item[];
	overrides: readonly Override[];
	balance: Minor;
	balanceAsOf: CalDate;
	today: CalDate;
	/**
	 * Payments marked missed at a check-in and not yet confirmed paid. Each stays reserved, whatever
	 * its date, and is counted once even if the schedule window also holds it.
	 */
	outstanding?: readonly Occurrence[];
	/**
	 * The total of logged expenses that still count (ADR-0012), default 0. That money has already left
	 * the account, so it lowers what is available before any reserved bill is covered.
	 */
	expenses?: Minor;
	/**
	 * The total of goal deposits that still count (ADR-0032), default 0. A deposit is money moved out
	 * to savings, so it counts exactly as a logged expense does, under the same rule, until a newer
	 * balance; with no goals nothing changes. Withdrawals are never here: the money is back in the
	 * account, and the next balance shows it.
	 */
	goalDeposits?: Minor;
	/**
	 * The paid marks standing now (a mark taken off, or a later check-in answer, is simply not here).
	 * One made before its occurrence's due date is an early payment (ADR-0020): never reserved, never
	 * set aside for, and off the number at once unless the balance already holds it (`markCounts`).
	 * A payment in `outstanding` (answered "did not go out") outranks its mark and is reserved again.
	 */
	paidMarks?: readonly PaidMark[];
	/** When the balance was read (ISO); null or missing is before every mark. See `markCounts`. */
	balanceReadAt?: string | null;
	/**
	 * Parts paid early (ADR-0034). Each comes off at once as a whole early payment does, and the rest
	 * stays reserved for its due date. See `ledger` in carry.ts.
	 */
	paidParts?: readonly PaidPart[];
	/**
	 * Payday-update answers given from Phase 14 on. What was not paid carries into the item's next
	 * payment, or is held back alone when there is none. Older answers stay in `outstanding`.
	 */
	carryAnswers?: readonly CarryAnswer[];
};

/**
 * What is safe to spend until the next payday. Deliberately conservative: it subtracts every bill
 * and loan payment dated after the balance up to the next payday, adds only income that has
 * already landed, and holds back each yearly and quarterly bill's equal share per payday.
 * Throws if no payday is scheduled after `today`.
 */
export function safeToSpend(input: SafeToSpendInput): SafeToSpend {
	const { items, overrides, balance, balanceAsOf, today, outstanding = [] } = input;
	// Goal deposits are money gone from the account, as logged expenses are (ADR-0032).
	const spent = add(input.expenses ?? minor(0), input.goalDeposits ?? minor(0));
	const missed = new Set(outstanding.map((o) => earlyKey(o.itemId, o.originalDate)));
	const answers = input.carryAnswers ?? [];
	// A payday-update answer outranks a mark, as "did not go out" does.
	const settled =
		answers.length === 0
			? missed
			: new Set([...missed, ...answers.map((a) => earlyKey(a.itemId, a.originalDate))]);
	const early = earlyPayments(items, overrides, input.paidMarks ?? [], settled);
	const earlyKeys = new Set(
		early.map((e) => earlyKey(e.occurrence.itemId, e.occurrence.originalDate))
	);
	const walk = ledger({
		items,
		overrides,
		today,
		paidParts: input.paidParts,
		paidMarks: input.paidMarks,
		carryAnswers: answers,
		missed
	});
	// A whole mark pays what is left: the rest after parts and the carry in.
	// Paid from somewhere else, nothing left the account: the payment is paid, and nothing comes off.
	const wholeOff = sum(
		early
			.filter((e) => !e.elsewhere && markCounts(e, balanceAsOf, input.balanceReadAt))
			.map(
				(e) =>
					walk.entries.get(earlyKey(e.occurrence.itemId, e.occurrence.originalDate))?.markPays ??
					e.occurrence.amount
			)
	);
	const partsPaid: PartPayment[] = [];
	for (const entry of walk.entries.values()) {
		for (const p of entry.parts) {
			partsPaid.push({
				...p,
				occurrence: entry.occurrence,
				countsOff: !p.elsewhere && markCounts(p, balanceAsOf, input.balanceReadAt)
			});
		}
	}
	partsPaid.sort(
		(a, b) =>
			(a.occurrence.date < b.occurrence.date
				? -1
				: a.occurrence.date > b.occurrence.date
					? 1
					: 0) ||
			(a.occurrence.itemId < b.occurrence.itemId
				? -1
				: a.occurrence.itemId > b.occurrence.itemId
					? 1
					: 0) ||
			(a.markedAt < b.markedAt ? -1 : a.markedAt > b.markedAt ? 1 : 0)
	);
	// An answer on a payment dated after the balance: what it says was paid has not left the balance.
	const answeredOff = sum(
		[...walk.entries.values()]
			.filter((e) => e.settledBy === 'answer' && e.occurrence.date > balanceAsOf)
			.map((e) => e.answerPaid)
	);
	const earlyOff = add(
		add(wholeOff, answeredOff),
		sum(partsPaid.filter((p) => p.countsOff).map((p) => p.amount))
	);

	const next = nextPayday(items, overrides, today);
	if (!next) throw new Error(`No payday is scheduled after ${today}`);

	const afterBalance = addDays(balanceAsOf, 1);
	const scheduled = expand(items, overrides, afterBalance, next).filter(
		(o) => o.kind !== 'income' && !earlyKeys.has(earlyKey(o.itemId, o.originalDate))
	);
	const seen = new Set(scheduled.map((o) => earlyKey(o.itemId, o.originalDate)));
	const carried: Occurrence[] = [];
	for (const o of outstanding) {
		const key = `${o.itemId}|${o.originalDate}`;
		if (seen.has(key)) continue;
		seen.add(key);
		carried.push(o);
	}
	// A payment a part or a carry touches is held back at what is left, with what the screen needs to
	// say so; one nothing touches is the occurrence itself, unchanged.
	const holdBack = (o: Occurrence): Reserved | null => {
		const entry = walk.entries.get(earlyKey(o.itemId, o.originalDate));
		if (!entry) return o;
		if (entry.left === 0) return null;
		if (entry.carriedIn === 0 && entry.partsTotal === 0) return o;
		return {
			...o,
			amount: entry.left,
			full: o.amount,
			...(entry.carriedIn > 0 && entry.carriedFrom
				? { carriedIn: entry.carriedIn, carriedFrom: entry.carriedFrom }
				: {}),
			...(entry.partsTotal > 0 ? { paidSoFar: entry.partsTotal } : {})
		};
	};
	const lines: Reserved[] = [];
	for (const o of [...carried, ...scheduled]) {
		const line = holdBack(o);
		if (line) lines.push(line);
	}
	// A carry resting in a payment outside the window (after the next payday, or on or before the
	// balance day and unanswered) is held back now, on a line of its own.
	const carryLine = (
		o: { itemId: string; kind: Occurrence['kind']; name: string },
		amount: Minor,
		from: CalDate
	): Reserved => ({
		itemId: o.itemId,
		kind: o.kind,
		name: o.name,
		date: from,
		amount,
		originalDate: from,
		carriedFrom: from,
		carry: true
	});
	for (const entry of walk.entries.values()) {
		const o = entry.occurrence;
		if (!entry.rests || entry.carryLeft === 0 || !entry.carriedFrom) continue;
		if (o.date >= afterBalance && o.date <= next && !entry.carryApart) continue;
		if (missed.has(earlyKey(o.itemId, o.originalDate))) continue;
		lines.push(carryLine(o, entry.carryLeft, entry.carriedFrom));
	}
	for (const owed of walk.owedAlone) {
		const item = items.find((i) => i.id === owed.itemId);
		if (item)
			lines.push(
				carryLine({ itemId: item.id, kind: item.kind, name: item.name }, owed.amount, owed.from)
			);
	}
	const reserved = lines.sort(
		(a, b) =>
			(a.date < b.date ? -1 : a.date > b.date ? 1 : 0) ||
			(a.itemId < b.itemId ? -1 : a.itemId > b.itemId ? 1 : 0) ||
			(a.originalDate < b.originalDate ? -1 : a.originalDate > b.originalDate ? 1 : 0) ||
			(a.carry === b.carry ? 0 : a.carry ? -1 : 1)
	);
	const incomeSinceBalance = expand(items, overrides, afterBalance, today).filter(
		(o) => o.kind === 'income'
	);

	const setAsides: SetAside[] = [];
	for (const item of items) {
		// Bills and loan payments alike (ADR-0009, amended 2026-12-07): a bill linked to a loan
		// becomes a loan payment, and is still saved for ahead.
		if (item.kind === 'income') continue;
		if (item.rule.kind !== 'quarterly' && item.rule.kind !== 'yearly') continue;

		const due = expand([item], overrides, addDays(today, 1), addDays(today, CYCLE_SEARCH_DAYS))[0];
		// Due on or before the next payday: it is in `reserved` instead.
		if (!due || due.date <= next) continue;
		// Paid early: no payday keeps saving for it (its money is in `earlyOff` or the balance).
		if (earlyKeys.has(earlyKey(due.itemId, due.originalDate))) continue;

		const previous = expand(
			[item],
			overrides,
			addDays(due.date, -CYCLE_SEARCH_DAYS),
			addDays(due.date, -1)
		).at(-1);
		const cycleStart = previous ? maxDate(previous.date, item.startsOn) : item.startsOn;

		const cyclePaydays = paydays(items, overrides, cycleStart, addDays(due.date, -1));
		const shares = cyclePaydays.length > 0 ? splitEvenly(due.amount, cyclePaydays.length) : [];
		const shareSoFar = sum(shares.filter((_, i) => cyclePaydays[i] <= today));
		// Parts toward the bill's own amount use the money already set aside first.
		const entry = walk.entries.get(earlyKey(due.itemId, due.originalDate));
		const partsOnOwn = entry ? Math.max(0, entry.partsTotal - entry.carriedIn) : 0;

		setAsides.push({
			itemId: item.id,
			name: item.name,
			held: minor(Math.max(0, shareSoFar - partsOnOwn)),
			dueDate: due.date,
			amount: due.amount
		});
	}
	setAsides.sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0));

	const previousPay = previousPayday(items, overrides, today);
	const balanceIsStale = previousPay !== null && balanceAsOf < previousPay;

	const heldBack = sum(setAsides.map((s) => s.held));
	const available = sub(
		sub(sub(add(balance, sum(incomeSinceBalance.map((o) => o.amount))), heldBack), spent),
		earlyOff
	);
	const amount = sub(available, sum(reserved.map((o) => o.amount)));

	let shortfall: Shortfall | null = null;
	if (amount < 0) {
		let running = minor(0);
		const uncovered: Occurrence[] = [];
		for (const occurrence of reserved) {
			running = add(running, occurrence.amount);
			if (running > available) uncovered.push(occurrence);
		}
		// Payments paid early that still count are spending already gone, like logged expenses; the
		// cause names whichever is larger (early on a tie), and the yearly-bill hold when it adds to it.
		const gone = spent + earlyOff;
		const main = earlyOff >= spent ? 'early' : 'logged';
		let cause: ShortfallCause;
		if (uncovered.length > 0) cause = 'due';
		else if (gone > 0 && available + gone >= 0) cause = main;
		else if (gone > 0) {
			if (heldBack === 0) cause = main;
			else cause = main === 'early' ? 'earlyHeld' : 'both';
		} else cause = heldBack > 0 ? 'held' : 'balance';
		shortfall = { short: neg(amount), available, uncovered, cause };
	}

	return {
		amount,
		nextPayday: next,
		reserved,
		setAsides,
		incomeSinceBalance,
		balanceIsStale,
		shortfall,
		paidEarly: early,
		paidEarlyOff: earlyOff,
		partsPaid
	};
}
