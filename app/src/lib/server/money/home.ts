/**
 * The home screen's number, from the data layer through `safeToSpend` to words ready to print. The
 * server does all of it, so the browser gets text and nothing to fetch (and little to run).
 */
import { dateParts, type CalDate } from '#lib/domain/dates.ts';
import { entryFor, ledger, type Ledger } from '#lib/domain/carry.ts';
import { paydays, previousPayday } from '#lib/domain/periods.ts';
import type { Occurrence } from '#lib/domain/schedule.ts';
import {
	safeToSpend,
	type Reserved,
	type SafeToSpend,
	type ShortfallCause
} from '#lib/domain/safeToSpend.ts';
import { dateText, moneyText } from '#lib/format.ts';
import { decimalText } from './homeMark.ts';
import type { Db } from '#lib/server/db/open.ts';
import { account } from '#lib/server/db/schema.ts';
import { eq } from 'drizzle-orm';
import { getLatestFinished, getOpenCheckIn, listOutstanding } from './checkin.ts';
import {
	listCarryAnswers,
	listPaidParts,
	loadPlan,
	standingPaidMarks,
	type Plan
} from './store.ts';
import { GENERAL, lastUsedTags, listTags } from './tags.ts';

/** The data layer plus the engine: what the performance test times. */
export type Computed =
	| {
			state: 'ready';
			plan: Plan;
			result: SafeToSpend;
			outstanding: Occurrence[];
			/** The walk over parts and carries, for what each line says it paid and has left (ADR-0034). */
			walk?: Ledger;
	  }
	| { state: 'no-balance'; plan: Plan }
	| { state: 'no-payday'; plan: Plan };

export async function computeSafe(db: Db, ownerId: number, now: Date): Promise<Computed> {
	const plan = await loadPlan(db, ownerId, now);
	if (!plan.balance) return { state: 'no-balance', plan };
	try {
		const outstanding = await listOutstanding(db, ownerId, plan.items);
		// Bills paid early come off the number (ADR-0020), unless the balance already holds them.
		const paidMarks = await standingPaidMarks(db, ownerId, plan.items, plan.settings.timeZone);
		// Parts paid early, and what the payday update left unpaid, come off or stay held back (ADR-0034).
		const paidParts = await listPaidParts(db, ownerId, plan.items, plan.settings.timeZone);
		const carryAnswers = await listCarryAnswers(db, ownerId, plan.items);
		const [acct] = await db.select().from(account).where(eq(account.ownerId, ownerId));
		const result = safeToSpend({
			items: plan.items,
			overrides: plan.overrides,
			balance: plan.balance.amount,
			balanceAsOf: plan.balance.asOf,
			today: plan.today,
			outstanding,
			expenses: plan.expensesTotal,
			goalDeposits: plan.goalDeposits,
			paidMarks,
			paidParts,
			carryAnswers,
			balanceReadAt: acct?.balanceSavedAt ?? null
		});
		// The same walk the number made, kept for the words (empty without parts or answers).
		const walk = ledger({
			items: plan.items,
			overrides: plan.overrides,
			today: plan.today,
			paidParts,
			paidMarks,
			carryAnswers,
			missed: new Set(outstanding.map((o) => `${o.itemId}|${o.originalDate}`))
		});
		return { state: 'ready', plan, result, outstanding, walk };
	} catch {
		// safeToSpend throws only when no payday is scheduled after today.
		return { state: 'no-payday', plan };
	}
}

const SHORT_MONTHS = [
	'Jan',
	'Feb',
	'Mar',
	'Apr',
	'May',
	'Jun',
	'Jul',
	'Aug',
	'Sep',
	'Oct',
	'Nov',
	'Dec'
];

/** "Oct 25", with the year only when it is not this one: how "unpaid from Oct 25" names a day. */
export function shortDate(date: CalDate, today: CalDate): string {
	const { y, m, d } = dateParts(date);
	return `${SHORT_MONTHS[m - 1]} ${d}${y === dateParts(today).y ? '' : ` ${y}`}`;
}

/**
 * The words for a payment a part or a carry touches (ADR-0034), or undefined when none does:
 * "$75.00 left of $150.00", "$150.00 + $75.00 unpaid from Oct 25", or both together. `left` is what
 * is still to pay (the carry in included); `full` the payment's own amount.
 */
export function leftWords(
	line: {
		left: number;
		full?: number;
		paidSoFar?: number;
		carriedIn?: number;
		carriedFrom?: CalDate;
		/** What of the carry is still unpaid (parts pay it first); defaults to all of `carriedIn`. */
		carryLeft?: number;
	},
	money: (n: number) => string,
	today: CalDate
): string | undefined {
	if (line.full === undefined) return undefined;
	const carried = line.carriedIn ?? 0;
	const from = carried > 0 && line.carriedFrom ? shortDate(line.carriedFrom, today) : null;
	if ((line.paidSoFar ?? 0) > 0) {
		const stillUnpaid = line.carryLeft ?? carried;
		return `${money(line.left)} left of ${money(line.full + carried)}${
			from && stillUnpaid > 0 ? `, with ${money(stillUnpaid)} unpaid from ${from}` : ''
		}`;
	}
	return from ? `${money(line.full)} + ${money(carried)} unpaid from ${from}` : undefined;
}

export type Line = {
	name: string;
	date: string;
	amount: string;
	/** A payment marked missed at a check-in and not yet confirmed paid. */
	missed?: boolean;
	/** The schedule item it comes from, so the line can open it (to skip or move one payment). */
	itemId?: string;
};

/** A bill or loan payment kept aside until the next payday, with what "Paid early" needs. */
export type ReservedLine = Line & {
	/** "$75.00 left of $150.00", "$150.00 + $75.00 unpaid from Oct 25", or the carry held on its own. */
	note?: string;
	/** An unpaid amount held back on its own line (no "Paid early" there). */
	carry?: true;
	/** What is left to pay, in minor units and as a field's text: what "Paid early" starts from. */
	leftMinor?: number;
	leftField?: string;
	/** Half of what is left, as words and as a field's text: "Paid early"'s second choice. */
	half?: { amount: string; field: string };
	/** Part of it is paid already (its grey check); the rest is what is kept aside. */
	partPaid?: true;
	/** The day the schedule's rule gave it (ISO), so the form names the right payment. */
	originalDate?: string;
	/** Still ahead of today: "Paid early" is offered (a payment already due is not early). */
	canMarkEarly?: boolean;
};

/** A bill due before the next payday that was paid early, so it is no longer kept aside. */
export type PaidEarlyLine = {
	name: string;
	date: string;
	amount: string;
	/** "Fri, Nov 6 2026": the day it was marked. */
	paidOn: string;
	/** "Paid early on Fri, Nov 6 2026", and ", from somewhere else" when it was (ADR-0020). */
	label: string;
	itemId: string;
	originalDate: string;
};

/** One part paid early, as the breakdown says it: "Paid $75.00 early: Electric". */
export type PartLine = {
	/** The part's own id, for "Take off". */
	id: string;
	name: string;
	/** "Paid $75.00 early" */
	text: string;
	/** "Fri, Nov 6 2026": the day it was paid. */
	paidOn: string;
	/** "Due Fri, Nov 20 2026" */
	due: string;
	itemId: string;
	/** Still ahead of today: the part can be taken off. */
	canTakeOff: boolean;
};

/** One logged expense as the home screen lists it. */
export type ExpenseLine = {
	id: number;
	/** What it was for, or "Expense" when the note was left empty. */
	name: string;
	/** "Fri, Nov 6 2026" */
	date: string;
	amount: string;
};

/** What the home screen offers about the check-in. */
export type CheckInPrompt = {
	/** Today is a payday. */
	payday: boolean;
	/** A check-in was started and not finished. */
	open: boolean;
	/** A check-in was finished today. */
	doneToday: boolean;
	/** The one nudge to show, if any; see `nudgeFor`. */
	nudge: 'resume' | 'payday' | null;
};

/**
 * Which nudge the home screen shows. A check-in that is half done comes first, whatever the day;
 * otherwise payday asks for one, unless one was already finished today.
 */
export function nudgeFor(state: Omit<CheckInPrompt, 'nudge'>): CheckInPrompt['nudge'] {
	if (state.open) return 'resume';
	if (state.payday && !state.doneToday) return 'payday';
	return null;
}

export type HomeView =
	| { state: 'no-balance' | 'no-payday'; today: string }
	| {
			state: 'ready';
			amount: string;
			negative: boolean;
			/** "Friday, Nov 6" */
			until: string;
			balance: string;
			balanceDate: string;
			/** The ISO date, to prefill the update-balance form. */
			today: string;
			stale: boolean;
			lastPayday: string | null;
			reserved: ReservedLine[];
			/** Early-paid payments due before the next payday: shown beside the list, not counted in it. */
			paidEarlyLines: PaidEarlyLine[];
			/** Parts paid early that count toward the number, or can still be taken off (ADR-0034). */
			parts: PartLine[];
			reservedTotal: string;
			setAsides: { name: string; held: string; amount: string; due: string }[];
			incomeSince: Line[];
			shortfall: { short: string; uncovered: Line[]; cause: ShortfallCause } | null;
			/** Logged spending that still counts toward the number (ADR-0012), newest first. */
			expenses: ExpenseLine[];
			/** Their total, as money text. */
			expensesTotal: string;
			/** Bills paid early that came off the number because the balance does not hold them yet; null when none. */
			paidEarlyOff: string | null;
			/** Put into goals since the balance, which came off the number (ADR-0032); null when none. */
			goalsOff?: string | null;
			checkIn: CheckInPrompt;
			/**
			 * The person's tag names, offered by the expense form, and the tags it starts at: those of
			 * the expense logged last, or General (names with commas between). Missing in a copy kept
			 * before tags (ADR-0031), which shows no tag field.
			 */
			tagNames?: string[];
			startTags?: string;
	  };

export function presentHome(
	computed: Computed,
	checkIn: CheckInPrompt = { payday: false, open: false, doneToday: false, nudge: null }
): HomeView {
	if (computed.state !== 'ready') return { state: computed.state, today: computed.plan.today };
	const { plan, result } = computed;
	const { today } = plan;
	const balance = plan.balance!;
	const currency = plan.settings.currency;
	const money = (n: number) => moneyText(n, currency);
	const missedKeys = new Set(computed.outstanding.map((o) => `${o.itemId}|${o.originalDate}`));
	const line = (o: {
		name: string;
		date: CalDate;
		amount: number;
		itemId?: string;
		originalDate?: CalDate;
	}): Line => ({
		name: o.name,
		date: dateText(o.date),
		amount: money(o.amount),
		...(missedKeys.has(`${o.itemId}|${o.originalDate}`) ? { missed: true } : {}),
		...(o.itemId ? { itemId: o.itemId } : {})
	});
	const reservedLine = (o: Reserved): ReservedLine => {
		if (o.carry) {
			// An unpaid amount held back alone: its own line, paid at the payday update, tagged
			// "Missed, still owed" as an unpaid payment always has been on the home screen.
			return {
				name: o.name,
				date: '',
				amount: money(o.amount),
				missed: true,
				carry: true,
				note: `${money(o.amount)} unpaid from ${shortDate(o.carriedFrom ?? o.date, today)}, held back now`,
				...(o.itemId ? { itemId: o.itemId } : {})
			};
		}
		const note = leftWords(
			{
				left: o.amount,
				full: o.full,
				paidSoFar: o.paidSoFar,
				carriedIn: o.carriedIn,
				carriedFrom: o.carriedFrom,
				carryLeft: computed.walk
					? entryFor(computed.walk, o.itemId, o.originalDate)?.carryLeft
					: undefined
			},
			money,
			today
		);
		const canMarkEarly = o.date > today && o.itemId && o.amount > 0;
		const half = Math.round(o.amount / 2);
		return {
			...line(o),
			originalDate: o.originalDate,
			...(note ? { note } : {}),
			...((o.paidSoFar ?? 0) > 0 ? { partPaid: true as const } : {}),
			...(canMarkEarly
				? {
						canMarkEarly: true,
						leftMinor: o.amount,
						leftField: decimalText(o.amount),
						...(half > 0 && half < o.amount
							? { half: { amount: money(half), field: decimalText(half) } }
							: {})
					}
				: {})
		};
	};
	const last = previousPayday(plan.items, plan.overrides, today);
	const earlyKeys = new Set(
		result.paidEarly.map((e) => `${e.occurrence.itemId}|${e.occurrence.originalDate}`)
	);
	let reservedTotal = 0;
	for (const o of result.reserved) reservedTotal += o.amount;

	return {
		state: 'ready',
		amount: money(result.amount),
		negative: result.amount < 0,
		until: dateText(result.nextPayday),
		balance: money(balance.amount),
		balanceDate: dateText(balance.asOf),
		today,
		stale: result.balanceIsStale,
		lastPayday: last ? dateText(last) : null,
		reserved: result.reserved.map(reservedLine),
		paidEarlyLines: result.paidEarly
			// The kept-aside list's own window: after the balance's day, not yet past, up to the next payday.
			.filter(
				(e) =>
					e.occurrence.date > balance.asOf &&
					e.occurrence.date >= today &&
					e.occurrence.date <= result.nextPayday
			)
			.map((e) => {
				// What was paid on that payment: its parts and the whole mark that paid the rest, the
				// carry that came in included, so the line adds up with "less $X you paid early".
				const entry = computed.walk
					? entryFor(computed.walk, e.occurrence.itemId, e.occurrence.originalDate)
					: undefined;
				const paid = entry && !entry.carryApart ? entry.partsTotal + entry.markPays : null;
				return { ...e, paid };
			})
			.map(({ paid, ...e }) => ({
				name: e.occurrence.name,
				date: dateText(e.occurrence.date),
				amount: money(paid ?? e.occurrence.amount),
				paidOn: dateText(e.paidOn),
				label: `Paid early on ${dateText(e.paidOn)}${e.elsewhere ? ', from somewhere else' : ''}`,
				itemId: e.occurrence.itemId,
				originalDate: e.occurrence.originalDate
			})),
		parts: result.partsPaid
			// What still counts toward the number, or can still be taken off: not years of old parts.
			.filter((p) => p.countsOff || p.occurrence.date > today)
			// A part inside a standing whole mark is already in that mark's line: not listed twice.
			.filter((p) => !earlyKeys.has(`${p.occurrence.itemId}|${p.occurrence.originalDate}`))
			.map((p) => ({
				id: p.id,
				name: p.occurrence.name,
				text: `Paid ${money(p.amount)} early${p.elsewhere ? ' from somewhere else' : ''}`,
				paidOn: dateText(p.paidOn),
				due: `Due ${dateText(p.occurrence.date)}`,
				itemId: p.occurrence.itemId,
				canTakeOff: p.occurrence.date > today
			})),
		reservedTotal: money(reservedTotal),
		setAsides: result.setAsides.map((s) => ({
			name: s.name,
			held: money(s.held),
			amount: money(s.amount),
			due: dateText(s.dueDate)
		})),
		incomeSince: result.incomeSinceBalance.map(line),
		shortfall: result.shortfall
			? {
					short: money(result.shortfall.short),
					uncovered: result.shortfall.uncovered.map(line),
					cause: result.shortfall.cause
				}
			: null,
		checkIn,
		expenses: plan.expenses.map((e) => ({
			id: e.id,
			name: e.note ?? 'Expense',
			date: dateText(e.spentOn),
			amount: money(e.amount)
		})),
		expensesTotal: money(plan.expensesTotal),
		paidEarlyOff: result.paidEarlyOff > 0 ? money(result.paidEarlyOff) : null,
		goalsOff: plan.goalDeposits > 0 ? money(plan.goalDeposits) : null
	};
}

/** Whether to nudge toward a check-in: it is payday, one is half done, or one was done today. */
export async function checkInPrompt(db: Db, ownerId: number, plan: Plan): Promise<CheckInPrompt> {
	const latest = await getLatestFinished(db, ownerId);
	const state = {
		payday: paydays(plan.items, plan.overrides, plan.today, plan.today).length > 0,
		open: (await getOpenCheckIn(db, ownerId)) !== null,
		doneToday: latest !== null && latest.asOf === plan.today
	};
	return { ...state, nudge: nudgeFor(state) };
}

export async function buildHome(db: Db, ownerId: number, now: Date): Promise<HomeView> {
	return (await buildHomeScreen(db, ownerId, now)).home;
}

/**
 * What the phone's offline copy needs beyond the words on the screen (ADR-0029): the number in
 * minor units, so an expense logged offline can come off it, and the dates and zone that say when
 * the copy stops being this paycheck's. Only when there is a number.
 */
export type CopyFacts = {
	amountMinor: number;
	/** The logged expenses that count, in minor units: their total grows by each one queued. */
	expensesTotalMinor: number;
	currency: string | null;
	/** The balance's day: an expense logged offline counts when it is on or after it (ADR-0012). */
	balanceAsOf: CalDate;
	nextPayday: CalDate;
	timeZone: string;
	/** When the server worked the number out, ISO: what "Offline: from" shows. */
	at: string;
};

export async function buildHomeScreen(
	db: Db,
	ownerId: number,
	now: Date
): Promise<{ home: HomeView; facts: CopyFacts | null }> {
	const computed = await computeSafe(db, ownerId, now);
	const home = presentHome(computed, await checkInPrompt(db, ownerId, computed.plan));
	if (computed.state !== 'ready') return { home, facts: null };
	if (home.state === 'ready') {
		home.tagNames = (await listTags(db, ownerId)).map((t) => t.name);
		home.startTags = (await lastUsedTags(db, ownerId)).join(', ') || GENERAL;
	}
	const { plan, result } = computed;
	return {
		home,
		facts: {
			amountMinor: result.amount,
			expensesTotalMinor: plan.expensesTotal,
			currency: plan.settings.currency,
			balanceAsOf: plan.balance!.asOf,
			nextPayday: result.nextPayday,
			timeZone: plan.settings.timeZone ?? 'UTC',
			at: now.toISOString()
		}
	};
}
