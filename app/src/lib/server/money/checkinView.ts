/**
 * Each check-in screen as words ready to print: the step the saved check-in has reached, the numbers
 * it shows, and what to prefill. The server does all of it; the page only prints.
 */
import { addDays, type CalDate } from '#lib/domain/dates.ts';
import { ledger } from '#lib/domain/carry.ts';
import { formatMinor } from '#lib/domain/money.ts';
import { nextPayday, paydays } from '#lib/domain/periods.ts';
import { planPaychecks } from '#lib/domain/plan.ts';
import { earlyKey, earlyPayments } from '#lib/domain/safeToSpend.ts';
import { expand } from '#lib/domain/schedule.ts';
import { dateText, moneyText } from '#lib/format.ts';
import type { Db } from '#lib/server/db/open.ts';
import {
	cardSpentOf,
	checkInContext,
	earlyLines,
	finishedAnswerRows,
	finishedCarryRows,
	getLatestFinished,
	getOpenCheckIn,
	listFinished,
	loanLines,
	partLines,
	savedCarryPayments,
	savedLines,
	scheduledPay,
	type CheckInRow,
	type PaymentLine,
	type SavedRow
} from './checkin.ts';
import { occurrenceKey } from './checkinForm.ts';
import { buildHome, type HomeView } from './home.ts';
import { countingExpenses } from './expenses.ts';
import { checkInBalances, listLoans } from './loans.ts';
import { TYPE_LABELS } from './loanForm.ts';
import { earlyPayOffer } from './payCameEarly.ts';

/** The payday after `date`, as words; null when none is scheduled. */
function nextPaydayText(
	items: Parameters<typeof nextPayday>[0],
	overrides: Parameters<typeof nextPayday>[1],
	date: CalDate
): string | null {
	const after = nextPayday(items, overrides, date);
	return after === null ? null : dateText(after);
}
import { presentPaycheck, type PaycheckView } from './planView.ts';
import { paidOccurrences, standingPaidMarks } from './store.ts';

/** The steps of a check-in: one more when there are loans to confirm. */
export const stepCountFor = (hasLoans: boolean) => (hasLoans ? 6 : 5);
const STEP_NUMBER = { pay: 1, balance: 2, spending: 3, payments: 4, loans: 5 } as const;

/** "45 seconds", "4 minutes 12 seconds". */
export function durationText(seconds: number): string {
	const s = Math.max(0, Math.round(seconds));
	if (s < 60) return `${s} ${s === 1 ? 'second' : 'seconds'}`;
	const m = Math.floor(s / 60);
	const rest = s % 60;
	const minutes = `${m} ${m === 1 ? 'minute' : 'minutes'}`;
	return rest === 0 ? minutes : `${minutes} ${rest} ${rest === 1 ? 'second' : 'seconds'}`;
}

export type SpendingWords = {
	/** "You spent $123.45", "You spent nothing", "$20.00 more arrived than expected". */
	headline: string;
	spent: string;
	negative: boolean;
};

export function spendingWords(spentMinor: number, currency: string | null): SpendingWords {
	const money = (n: number) => moneyText(n, currency);
	if (spentMinor > 0) {
		return {
			headline: `You spent ${money(spentMinor)}`,
			spent: money(spentMinor),
			negative: false
		};
	}
	if (spentMinor === 0) {
		return { headline: 'You spent nothing', spent: money(0), negative: false };
	}
	return {
		headline: `You have ${money(-spentMinor)} more than expected`,
		spent: money(spentMinor),
		negative: true
	};
}

/**
 * What went into goals since the last balance, as money text, or null for none. It left the account
 * but was moved to savings, so it is not in what was spent (ADR-0032).
 */
export const savedText = (savedMinor: number | null, currency: string | null): string | null =>
	savedMinor !== null && savedMinor > 0 ? moneyText(savedMinor, currency) : null;

/** Logged against spent, in words. */
export type LoggedWords = {
	logged: string;
	spent: string;
	/** Spent less logged, when more went out than was logged; else null. */
	notLogged: string | null;
	/** One plain sentence, never a telling-off. */
	sentence: string;
};

/**
 * The expenses logged since the last balance, set beside what was spent. Null when nothing was
 * logged, so a check-in with no log reads exactly as it always did. A card purchase that was logged
 * is matched by the card's growth, which is already inside `spentMinor`: it is never added twice.
 */
export function loggedWords(
	spentMinor: number,
	loggedMinor: number | null,
	currency: string | null
): LoggedWords | null {
	if (loggedMinor === null) return null;
	const money = (n: number) => moneyText(n, currency);
	const diff = spentMinor - loggedMinor;
	const base = { logged: money(loggedMinor), spent: money(spentMinor) };
	if (diff > 0) {
		return {
			...base,
			notLogged: money(diff),
			sentence: `You did not log ${money(diff)} of what you spent. This is only information. It is normal to miss some.`
		};
	}
	if (diff === 0) {
		return { ...base, notLogged: null, sentence: 'Everything you spent was logged.' };
	}
	return {
		...base,
		notLogged: null,
		sentence: `You logged ${money(-diff)} more than your bank shows. It can be cash, or a payment the bank has not taken yet.`
	};
}

/** "Logged $80.00 of $100.00 spent", for the lists of past check-ins. */
export function loggedLine(
	spentMinor: number,
	loggedMinor: number | null,
	currency: string | null
): string | null {
	if (loggedMinor === null) return null;
	const money = (n: number) => moneyText(n, currency);
	if (spentMinor <= 0) return `Logged ${money(loggedMinor)}`;
	return loggedMinor > spentMinor
		? `Logged ${money(loggedMinor)}, more than the ${money(spentMinor)} spent`
		: `Logged ${money(loggedMinor)} of ${money(spentMinor)} spent`;
}

type Common = { stepNumber: number; stepCount: number; today: string };

export type CheckInView =
	| {
			step: 'start';
			today: string;
			since: string;
			last: { date: string; balance: string } | null;
			payday: boolean;
			/** "Got your pay early?": the main pay's next payday and what it brings; null on payday. */
			/**
			 * The next pay, offered on a day that is not payday: its day, what it brings, and the payday
			 * after it, which moving it leaves where it is (null when none is scheduled).
			 */
			earlyPay: { date: string; amount: string; after: string | null } | null;
	  }
	| (Common & {
			step: 'pay';
			since: string;
			scheduled: string | null;
			scheduledLines: { name: string; date: string; amount: string }[];
			/** What the amount box starts with when the owner has typed nothing. */
			amount: string;
			landed: 'yes' | 'no' | '';
	  })
	| (Common & { step: 'balance'; balance: string })
	| (Common & {
			step: 'spending';
			baseBalance: string;
			baseDate: string;
			pay: string;
			paid: string;
			expected: string;
			actual: string;
			spending: SpendingWords;
			/** Put into goals since the last balance: moved to savings, not spent. Null when none. */
			saved: string | null;
			/** A credit card is in the ledger, so its purchases are counted at the loans step. */
			hasCard: boolean;
			/** Logged since the last balance; null when nothing was logged. */
			logged: string | null;
			/** With no card in the ledger: logged against spent. */
			comparison: LoggedWords | null;
	  })
	| (Common & {
			step: 'payments';
			since: string;
			lines: {
				key: string;
				name: string;
				date: string;
				/** What is left to pay: the carry in counted, the parts taken off. */
				amount: string;
				/** "7,500 left of 15,000", "15,000 + 7,500 unpaid from Oct 25", or the held amount's sentence. */
				detail: string | null;
				carried: boolean;
				/** An unpaid amount asked on its own line. */
				held: boolean;
				/** Another payment of it follows, so what stays unpaid goes on to it; otherwise it stays owed. */
				goesOn: boolean;
				chosen: 'paid' | 'missed' | 'part' | '';
				/** What the amount box starts with: the saved part, in plain digits. */
				part: string;
			}[];
			/** Parts paid early and due in this update's window: counted already, so no answer is needed. */
			parts: {
				key: string;
				name: string;
				date: string;
				amount: string;
				/** "Mon, Nov 16". */
				paidOn: string;
				/** Paid from somewhere else: it never left the account (ADR-0020, 2026-12-07). */
				elsewhere: boolean;
			}[];
			/** Paid early and due in this update's window: already answered, so no answer is needed. */
			early: {
				key: string;
				name: string;
				date: string;
				amount: string;
				/** "Paid early on Mon, Nov 9". */
				paidOn: string;
				elsewhere: boolean;
			}[];
	  })
	| (Common & {
			step: 'loans';
			since: string;
			lines: {
				id: number;
				name: string;
				kind: string;
				isCard: boolean;
				/** What the app expects, in words. */
				expected: string;
				/** What the box starts with: the saved answer, or the expected balance. */
				value: string;
			}[];
	  })
	| (Common & {
			step: 'finish';
			pay: string;
			actual: string;
			expected: string;
			spending: SpendingWords;
			/** Moved to savings for goals, not spent (ADR-0032); null when none. */
			saved: string | null;
			/** Spent on a card since the last check-in, or null when there was none. */
			cardPurchases: string | null;
			/** Logged against everything spent, card purchases included; null when nothing was logged. */
			comparison: LoggedWords | null;
			paidCount: number;
			/** Not paid in full: what is unpaid, and what goes on to the next payment. */
			missed: { name: string; amount: string }[];
	  });

const plain = (n: number | null) => (n === null ? '' : formatMinor(n));

/** The screen for the check-in under way, or the start screen when there is none. */
export async function presentCheckIn(
	db: Db,
	ownerId: number,
	now: Date
): Promise<CheckInView | null> {
	const ctx = await checkInContext(db, ownerId, now);
	if (!ctx) return null;
	const { plan } = ctx;
	const currency = plan.settings.currency;
	const money = (n: number) => moneyText(n, currency);
	const today = plan.today;
	const since = dateText(ctx.base.asOf);
	const open = await getOpenCheckIn(db, ownerId);

	if (!open) {
		const last = await getLatestFinished(db, ownerId);
		const next = earlyPayOffer(plan.items, plan.overrides, today);
		return {
			step: 'start',
			today,
			since,
			last: last
				? { date: dateText(last.asOf as CalDate), balance: money(last.balanceMinor ?? 0) }
				: null,
			payday: paydays(plan.items, plan.overrides, today, today).length > 0,
			earlyPay: next
				? {
						date: dateText(next.date),
						amount: money(next.amount),
						// Only this one pay moves: the payday after it stays on its own day.
						after: nextPaydayText(plan.items, plan.overrides, next.date)
					}
				: null
		};
	}

	const openLoans = await listLoans(db, ownerId);
	const stepCount = stepCountFor(openLoans.length > 0);
	const common: Common = {
		stepNumber: STEP_NUMBER[open.currentStep as keyof typeof STEP_NUMBER] ?? stepCount,
		stepCount,
		today
	};

	switch (open.currentStep) {
		case 'pay': {
			const pay = scheduledPay(ctx);
			const saved = open.payLanded;
			return {
				...common,
				step: 'pay',
				since,
				scheduled: pay.lines.length > 0 ? money(pay.total) : null,
				scheduledLines: pay.lines.map((o) => ({
					name: o.name,
					date: dateText(o.date),
					amount: money(o.amount)
				})),
				amount:
					saved && open.payAmountMinor !== null
						? plain(open.payAmountMinor)
						: plain(pay.total || null),
				landed: saved === null ? (pay.lines.length > 0 ? 'yes' : 'no') : saved ? 'yes' : 'no'
			};
		}
		case 'balance':
			return { ...common, step: 'balance', balance: plain(open.balanceMinor) };
		case 'spending': {
			const payAmount = open.payLanded ? (open.payAmountMinor ?? 0) : 0;
			const expected = open.expectedMinor ?? 0;
			const hasCard = openLoans.some((l) => l.type === 'credit-card');
			const counting = await countingExpenses(db, ownerId);
			const loggedMinor = counting.expenses.length > 0 ? counting.total : null;
			return {
				...common,
				step: 'spending',
				baseBalance: money(ctx.base.amount),
				baseDate: since,
				pay: money(payAmount),
				paid: money(ctx.base.amount + payAmount - expected),
				expected: money(expected),
				actual: money(open.balanceMinor ?? 0),
				spending: spendingWords(open.spentMinor ?? 0, currency),
				saved: savedText(open.savedMinor, currency),
				hasCard,
				logged: loggedMinor === null ? null : money(loggedMinor),
				comparison: hasCard ? null : loggedWords(open.spentMinor ?? 0, loggedMinor, currency)
			};
		}
		case 'loans': {
			const saved = await checkInBalances(db, ownerId, open.id);
			const expectations = await loanLines(db, ownerId, ctx, open.id);
			return {
				...common,
				step: 'loans',
				since,
				lines: expectations.map(({ loan, expected }) => ({
					id: Number(loan.id),
					name: loan.name,
					kind: TYPE_LABELS[loan.type],
					isCard: loan.type === 'credit-card',
					expected: money(expected),
					value: plain(saved.get(Number(loan.id)) ?? expected)
				}))
			};
		}
		case 'payments': {
			const { lines, choices } = await savedLines(db, ownerId, ctx, open.id);
			// A bill marked paid on the plan starts ticked; an answer already given here stands.
			// One paid early is not here: it is answered already (below) unless this update says it
			// did not go out, and then its saved answer, "missed", is the one shown.
			const paid = await paidOccurrences(db, ownerId, plan.items);
			const hasNext = (l: PaymentLine) => {
				const item = plan.items.find((i) => i.id === l.occurrence.itemId);
				if (!item) return false;
				const from = addDays(l.occurrence.date, 1);
				const mine = plan.overrides.filter((o) => o.itemId === item.id);
				return expand([item], mine, from, addDays(from, 400)).length > 0;
			};
			const missed = new Set([...choices].filter(([, v]) => v === 'missed').map(([k]) => k));
			return {
				...common,
				step: 'payments',
				since,
				early: earlyLines(ctx, missed).map(({ key, line }) => ({
					key,
					name: line.occurrence.name,
					date: dateText(line.occurrence.date),
					amount: money(line.occurrence.amount),
					paidOn: dateText(line.paidOn),
					elsewhere: line.elsewhere === true
				})),
				parts: partLines(ctx, missed).map(({ key, line }) => ({
					key: `${key}|${line.partId}`,
					name: line.occurrence.name,
					date: dateText(line.occurrence.date),
					amount: money(line.occurrence.amount),
					paidOn: dateText(line.paidOn),
					elsewhere: line.elsewhere === true
				})),
				lines: lines.map((l) => {
					const choice = choices.get(l.key);
					return {
						key: l.key,
						name: l.occurrence.name,
						date: l.held ? '' : dateText(l.occurrence.date),
						amount: money(l.occurrence.amount),
						detail: lineDetail(l, money),
						carried: l.carried,
						held: l.held !== undefined,
						goesOn: hasNext(l),
						chosen:
							choice === undefined
								? !l.held && paid.has(l.key)
									? ('paid' as const)
									: ('' as const)
								: typeof choice === 'object'
									? ('part' as const)
									: choice,
						part: typeof choice === 'object' ? plain(choice.part) : ''
					};
				})
			};
		}
		default: {
			const { lines, choices } = await savedLines(db, ownerId, ctx, open.id);
			const early = earlyLines(
				ctx,
				new Set([...choices].filter(([, v]) => v === 'missed').map(([k]) => k))
			);
			const counting = await countingExpenses(db, ownerId);
			return {
				...common,
				step: 'finish',
				pay: money(open.payLanded ? (open.payAmountMinor ?? 0) : 0),
				actual: money(open.balanceMinor ?? 0),
				expected: money(open.expectedMinor ?? 0),
				spending: spendingWords(open.spentMinor ?? 0, currency),
				saved: savedText(open.savedMinor, currency),
				cardPurchases: cardSpentOf(open) > 0 ? money(cardSpentOf(open)) : null,
				comparison: loggedWords(
					open.spentMinor ?? 0,
					counting.expenses.length > 0 ? counting.total : null,
					currency
				),
				paidCount: lines.filter((l) => choices.get(l.key) === 'paid').length + early.length,
				missed: lines.flatMap((l) => {
					const choice = choices.get(l.key);
					if (choice === 'paid' || choice === undefined) return [];
					const unpaid =
						choice === 'missed' ? l.occurrence.amount : l.occurrence.amount - choice.part;
					return [{ name: l.occurrence.name, amount: money(unpaid) }];
				})
			};
		}
	}
}

/**
 * What a payment line says besides its amount: what parts paid, what came in unpaid from before, or
 * (for an unpaid amount on its own line) where it came from.
 */
function lineDetail(line: PaymentLine, money: (n: number) => string): string | null {
	if (line.held) {
		return `${money(line.occurrence.amount)} still unpaid from ${dateText(line.held.carriedFrom)}`;
	}
	const unpaid =
		line.carriedIn !== undefined && line.carriedFrom !== undefined
			? `${money(line.full ?? 0)} + ${money(line.carriedIn)} unpaid from ${dateText(line.carriedFrom)}`
			: null;
	if (line.paidSoFar !== undefined) {
		const of = money(line.occurrence.amount + line.paidSoFar);
		const left = `${money(line.occurrence.amount)} left of ${of}`;
		return unpaid ? `${left}: ${unpaid}` : left;
	}
	return unpaid;
}

/**
 * Each finished update's answers with what the same payment had been paid at its previous answer, so a
 * re-answer says what was paid then, not the total again.
 */
function withBefore(
	all: ReadonlyMap<number, SavedRow[]>
): Map<number, { row: SavedRow; before: number; same: boolean }[]> {
	const was = new Map<string, { paid: number; amount: number }>();
	const paidOf = (r: SavedRow) => (r.status === 'paid' ? r.amountMinor : (r.paidMinor ?? 0));
	const out = new Map<number, { row: SavedRow; before: number; same: boolean }[]>();
	for (const id of [...all.keys()].sort((a, b) => a - b)) {
		const list: { row: SavedRow; before: number; same: boolean }[] = [];
		for (const row of all.get(id)!) {
			const prev = was.get(occurrenceKey(String(row.itemId), row.originalDate));
			list.push({
				row,
				before: prev?.paid ?? 0,
				// Identical to the payment's previous answer: nothing to say that was not said then.
				same: prev !== undefined && prev.paid === paidOf(row) && prev.amount === row.amountMinor
			});
		}
		for (const { row } of list) {
			was.set(occurrenceKey(String(row.itemId), row.originalDate), {
				paid: paidOf(row),
				amount: row.amountMinor
			});
		}
		out.set(id, list);
	}
	return out;
}

/** The rows of one update worth a note: only a row identical to the payment's previous answer is dropped. */
function noted<T extends { same: boolean }>(list: readonly T[]): T[] {
	return list.filter((x) => !x.same);
}

/**
 * What an update paid on an unpaid line, in words from the line's own figures: "Rent: paid 4,000.00 of
 * 10,000.00; 6,000.00 goes on to ...". Null when nothing is left unpaid.
 */
function carryNote(
	name: string,
	paid: number,
	remaining: number,
	money: (n: number) => string,
	where: string
): string | null {
	if (remaining <= 0) return null;
	return paid > 0
		? `${name}: paid ${money(paid)} of ${money(paid + remaining)} that was unpaid; ${money(remaining)} ${where}`
		: `${name}: not paid; ${money(remaining)} that was unpaid ${where}`;
}

/**
 * One answer in words: "Rent: paid 2,000 of 5,000; 3,000 goes on to Sun, Nov 25 2026". An answer that
 * settles an unpaid amount in steps says what was paid now. Null when it was paid in full or is an old
 * answer that carries nothing. `where` finishes the sentence.
 */
function answerNote(
	row: Pick<SavedRow, 'status' | 'amountMinor' | 'paidMinor' | 'carries'>,
	before: number,
	name: string,
	money: (n: number) => string,
	where: string
): string | null {
	if (row.status === 'paid' || !row.carries) return null;
	const paid = row.paidMinor ?? 0;
	const rest = money(row.amountMinor - paid);
	if (paid - before > 0) {
		return before > 0
			? `${name}: paid ${money(paid - before)} more (${money(paid)} of ${money(row.amountMinor)} in all); ${rest} ${where}`
			: `${name}: paid ${money(paid)} of ${money(row.amountMinor)}; ${rest} ${where}`;
	}
	return `${name}: not paid; ${rest} ${where}`;
}

export type PlanLine = { date: string; name: string; amount: string; incoming: boolean };

export type DonePage = {
	today: string;
	date: string;
	balance: string;
	spending: SpendingWords;
	/** Moved to savings for goals, not spent (ADR-0032); null when none. */
	saved: string | null;
	duration: string;
	/** "Logged $X of $Y spent", when something was logged. */
	logged: string | null;
	/** Until the next payday: pay and payments in date order. */
	upcoming: PlanLine[];
	upcomingOut: string;
	/** Payments marked missed and still owed, which the number already holds back. */
	owed: { name: string; date: string; amount: string }[];
	/** What this payday update left unpaid and where it goes on to: a part, or a payment not paid. */
	carried: string[];
	home: HomeView;
	first: PaycheckView | null;
};

/** What the finished check-in ends on: what comes before the next payday, the new number, and the first paycheck. */
export async function presentDone(db: Db, ownerId: number, now: Date): Promise<DonePage | null> {
	const last = await getLatestFinished(db, ownerId);
	const ctx = await checkInContext(db, ownerId, now);
	if (!last || !ctx) return null;
	const { plan } = ctx;
	const currency = plan.settings.currency;
	const money = (n: number) => moneyText(n, currency);
	const today = plan.today;

	// (today, next payday]: the paycheck now under way, whatever the rhythm. With no payday on the
	// schedule there is nothing to count by, so it shows two weeks.
	const until = nextPayday(plan.items, plan.overrides, today) ?? addDays(today, 14);
	// A bill already paid early is not coming out of the account: it stays out of the list and the
	// total, as it does in the number and on the plan (ADR-0020).
	const paidMarks = await standingPaidMarks(db, ownerId, plan.items, plan.settings.timeZone);
	const earlyKeys = new Set(
		earlyPayments(plan.items, plan.overrides, paidMarks).map((e) =>
			earlyKey(e.occurrence.itemId, e.occurrence.originalDate)
		)
	);
	const coming = expand(plan.items, plan.overrides, addDays(today, 1), until).filter(
		(o) => !earlyKeys.has(earlyKey(o.itemId, o.originalDate))
	);
	let out = 0;
	for (const o of coming) if (o.kind !== 'income') out += o.amount;
	const first = planPaychecks(plan.items, plan.overrides, today, 1, paidMarks)[0];

	// What the update just saved left unpaid, and where it goes on to (the walk the number reads).
	const walk = ledger({
		items: plan.items,
		overrides: plan.overrides,
		today,
		paidParts: ctx.parts,
		paidMarks: ctx.marks,
		carryAnswers: ctx.carryAnswers
	});
	// Follows the chain: an answer that was itself answered again in the same stretch passes the
	// carry on to the payment after, and so on, until a payment that holds it or none is left.
	const whereTo = (start: string): string => {
		let key = start;
		let target: CalDate | null = null;
		for (let hops = 0; hops < 1000; hops++) {
			let next = null;
			for (const entry of walk.entries.values()) {
				const source = entry.carrySource;
				if (source && occurrenceKey(source.itemId, source.originalDate) === key) next = entry;
			}
			if (!next) {
				return target === null
					? 'stays owed until a payday update says it was paid'
					: `goes on to ${dateText(target)}`;
			}
			target = next.occurrence.date;
			if (next.settledBy === 'answer' && next.carryOut > 0) {
				key = occurrenceKey(next.occurrence.itemId, next.occurrence.originalDate);
				continue;
			}
			return `goes on to ${dateText(next.occurrence.date)}`;
		}
		return 'goes on to the next payment';
	};
	const carried: string[] = [];
	const nameOf = (itemId: number | string) =>
		plan.items.find((i) => i.id === String(itemId))?.name ?? 'A payment';
	const before = withBefore(await finishedAnswerRows(db, ownerId)).get(last.id) ?? [];
	for (const { row, before: was } of noted(before)) {
		const key = occurrenceKey(String(row.itemId), row.originalDate);
		const note = answerNote(row, was, nameOf(row.itemId), money, whereTo(key));
		if (note) carried.push(note);
	}
	// An unpaid line settled at this update, from its own figures: what was paid now, what is still
	// unpaid (the walk the number reads) and where it goes. Fully paid, there is nothing to say.
	for (const [key, paid] of await savedCarryPayments(db, ownerId, last.id)) {
		let remaining = 0;
		for (const entry of walk.entries.values()) {
			const src = entry.carrySource;
			if (src && occurrenceKey(src.itemId, src.originalDate) === key) remaining = entry.carryLeft;
		}
		for (const owed of walk.owedAlone) {
			if (occurrenceKey(owed.source.itemId, owed.source.originalDate) === key)
				remaining = owed.amount;
		}
		const note = carryNote(nameOf(key.split('|')[0]), paid, remaining, money, whereTo(key));
		if (note) carried.push(note);
	}

	return {
		today,
		date: dateText(last.asOf as CalDate),
		balance: money(last.balanceMinor ?? 0),
		spending: spendingWords(last.spentMinor ?? 0, currency),
		saved: savedText(last.savedMinor, currency),
		duration: durationText(last.durationSeconds ?? 0),
		logged: loggedLine(last.spentMinor ?? 0, last.loggedMinor, currency),
		upcoming: coming.map((o) => ({
			date: dateText(o.date),
			name: o.name,
			amount: money(o.amount),
			incoming: o.kind === 'income'
		})),
		upcomingOut: money(out),
		owed: ctx.outstanding.map((o) => ({
			name: o.name,
			date: dateText(o.date),
			amount: money(o.amount)
		})),
		carried,
		home: await buildHome(db, ownerId, now),
		first: first
			? presentPaycheck(
					first,
					today,
					currency,
					{ items: plan.items, paid: await paidOccurrences(db, ownerId, plan.items) },
					// Where the number's window ends, as on the plan: the same card says the same.
					first.payday > today ? first.payday : first.ends
				)
			: null
	};
}

export type HistoryRow = {
	id: number;
	date: string;
	pay: string;
	balance: string;
	expected: string;
	spending: SpendingWords;
	/** Moved to savings for goals, not spent (ADR-0032); null when none. */
	saved: string | null;
	duration: string;
	logged: string | null;
	/** Payments this update left unpaid, in words. */
	carried: string[];
};

function historyRow(row: CheckInRow, currency: string | null, carried: string[]): HistoryRow {
	const money = (n: number) => moneyText(n, currency);
	return {
		id: row.id,
		logged: loggedLine(row.spentMinor ?? 0, row.loggedMinor, currency),
		date: dateText(row.asOf as CalDate),
		pay: row.payLanded ? money(row.payAmountMinor ?? 0) : 'No pay received',
		balance: money(row.balanceMinor ?? 0),
		expected: money(row.expectedMinor ?? 0),
		spending: spendingWords(row.spentMinor ?? 0, currency),
		saved: savedText(row.savedMinor, currency),
		duration: durationText(row.durationSeconds ?? 0),
		carried
	};
}

export async function presentHistory(db: Db, ownerId: number, now: Date): Promise<HistoryRow[]> {
	const ctx = await checkInContext(db, ownerId, now);
	// With no balance there can be no check-ins; the settings still say the currency.
	if (!ctx) return [];
	const answers = withBefore(await finishedAnswerRows(db, ownerId));
	const carryRows = await finishedCarryRows(db, ownerId);
	const money = (n: number) => moneyText(n, ctx.plan.settings.currency);
	const nameOf = (itemId: number) =>
		ctx.plan.items.find((i) => i.id === String(itemId))?.name ?? 'A payment';
	return (await listFinished(db, ownerId)).map((r) =>
		historyRow(r, ctx.plan.settings.currency, [
			...noted(answers.get(r.id) ?? []).flatMap(({ row: a, before }) => {
				const note = answerNote(a, before, nameOf(a.itemId), money, 'went on to the next payment');
				return note ? [note] : [];
			}),
			...(carryRows.get(r.id) ?? []).map((c) =>
				c.amountMinor > 0
					? `${nameOf(c.itemId)}: paid ${money(c.amountMinor)} of what was unpaid`
					: `${nameOf(c.itemId)}: what was unpaid was not paid`
			)
		])
	);
}
