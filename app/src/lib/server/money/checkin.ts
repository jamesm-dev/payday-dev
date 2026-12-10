/**
 * The payday check-in, saved a step at a time. A check-in exists from the moment it is started, with
 * the step it has reached, so a dropped connection resumes where it stopped. The arithmetic is the
 * pure domain's (`#lib/domain/checkin.ts`); this file reads and writes what it needs.
 *
 * The balance a check-in starts from is the account's own: normally the last check-in's, because
 * finishing one saves its balance there, but a newer balance typed on the home screen is a better
 * starting point than an older check-in, so it wins.
 */
import { and, desc, eq, isNotNull, isNull } from 'drizzle-orm';
import {
	expectedBalance,
	incomeDueSince,
	paymentsSince,
	spentSince,
	type Base,
	type HeldCarry,
	type PaidEarlyLine,
	type PartLine
} from '#lib/domain/checkin.ts';
import { parseCalDate, type CalDate } from '#lib/domain/dates.ts';
import { cardPurchases } from '#lib/domain/loans.ts';
import { add, minor, sub, sum, type Minor } from '#lib/domain/money.ts';
import type { CarryAnswer, Item, Occurrence, PaidMark, PaidPart } from '#lib/domain/schedule.ts';
import { lockOwner } from '#lib/server/db/lock.ts';
import type { Db } from '#lib/server/db/open.ts';
import { carryPayment, checkIn, loanBalance, paymentConfirmation } from '#lib/server/db/schema.ts';
import { carryLineKey, occurrenceKey, type PayAnswer, type PaymentChoice } from './checkinForm.ts';
import {
	applyCheckInBalances,
	discardCheckInBalances,
	listLoans,
	loanExpectations,
	type LoanExpectation
} from './loans.ts';
import { countingExpenses } from './expenses.ts';
import { countingDeposits } from './goalDeposits.ts';
import {
	ensureAccount,
	latestFinishedAnswers,
	listCarryAnswers,
	listPaidParts,
	loadPlan,
	setBalance,
	standingPaidMarks,
	type Plan
} from './store.ts';

export const CHECKIN_STEPS = [
	'pay',
	'balance',
	'spending',
	'payments',
	'loans',
	'finish',
	'done'
] as const;
export type CheckInStep = (typeof CHECKIN_STEPS)[number];
export const isCheckInStep = (v: unknown): v is CheckInStep =>
	CHECKIN_STEPS.includes(v as CheckInStep);

export type CheckInRow = typeof checkIn.$inferSelect;

export type PaymentLine = {
	key: string;
	/** For an asked payment, `amount` is what is left to pay: parts and the carry in counted. */
	occurrence: Occurrence;
	/** True for a payment marked missed at an earlier check-in and still not confirmed paid. */
	carried: boolean;
	/** Set when parts or a carry touch the payment: its own amount, what parts paid, what came in. */
	full?: Minor;
	paidSoFar?: Minor;
	carriedIn?: Minor;
	carriedFrom?: CalDate;
	/**
	 * An unpaid amount asked on its own line (`key` is `carryLineKey`). Its answer re-answers the
	 * payment in `held.source`; `occurrence` stands for that payment with `amount` the unpaid amount.
	 */
	held?: HeldCarry;
};

const nowIso = (now: Date) => now.toISOString();

// ---- Outstanding payments ----

/**
 * Payments marked missed at a finished check-in and not confirmed paid since. The latest answer for
 * each occurrence wins, so a missed payment reappears at every check-in until it is confirmed paid.
 */
export async function listOutstanding(
	db: Db,
	ownerId: number,
	items: readonly Item[]
): Promise<Occurrence[]> {
	const out: Occurrence[] = [];
	for (const { pc } of (await latestFinishedAnswers(db, ownerId)).values()) {
		if (pc.status !== 'missed') continue;
		// A Phase 14 answer reaches the engine as a carry answer (`listCarryAnswers`); counting it here
		// too would hold one unpaid amount back twice. It still wins over an older row for its payment.
		if (pc.carries) continue;
		const item = items.find((i) => i.id === String(pc.itemId));
		out.push({
			itemId: String(pc.itemId),
			kind: item?.kind ?? 'bill',
			name: item?.name ?? 'A payment',
			date: parseCalDate(pc.dueDate),
			amount: minor(pc.amountMinor),
			originalDate: parseCalDate(pc.originalDate)
		});
	}
	return out.sort(
		(a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0) || (a.itemId < b.itemId ? -1 : 1)
	);
}

// ---- Reading ----

export async function getOpenCheckIn(db: Db, ownerId: number): Promise<CheckInRow | null> {
	const [row] = await db
		.select()
		.from(checkIn)
		.where(and(eq(checkIn.ownerId, ownerId), isNull(checkIn.finishedAt)))
		.orderBy(desc(checkIn.id))
		.limit(1);
	return row ?? null;
}

export function listFinished(db: Db, ownerId: number): Promise<CheckInRow[]> {
	return db
		.select()
		.from(checkIn)
		.where(and(eq(checkIn.ownerId, ownerId), isNotNull(checkIn.finishedAt)))
		.orderBy(desc(checkIn.id));
}

export const getLatestFinished = async (db: Db, ownerId: number): Promise<CheckInRow | null> => {
	const [row] = await db
		.select()
		.from(checkIn)
		.where(and(eq(checkIn.ownerId, ownerId), isNotNull(checkIn.finishedAt)))
		.orderBy(desc(checkIn.id))
		.limit(1);
	return row ?? null;
};

export async function readCheckIn(db: Db, ownerId: number, id: number): Promise<CheckInRow | null> {
	const [row] = await db
		.select()
		.from(checkIn)
		.where(and(eq(checkIn.id, id), eq(checkIn.ownerId, ownerId)));
	return row ?? null;
}

function stepOf(row: CheckInRow): CheckInStep {
	if (!isCheckInStep(row.currentStep)) throw new Error(`Unknown check-in step: ${row.currentStep}`);
	return row.currentStep;
}

// ---- What a check-in asks about ----

export type Context = {
	plan: Plan;
	base: Base;
	outstanding: Occurrence[];
	/** The paid marks standing now: the early ones are answered already (ADR-0020). */
	marks: PaidMark[];
	/** When the balance `base` came from was read (ISO), for a mark made the same day. */
	readAt: string | null;
	/** Parts paid early and the answers that carry an unpaid amount (ADR-0034). */
	parts: PaidPart[];
	carryAnswers: CarryAnswer[];
};

/** The plan, the balance to start from and the missed payments still owed. Null with no balance yet. */
export async function checkInContext(db: Db, ownerId: number, now: Date): Promise<Context | null> {
	const plan = await loadPlan(db, ownerId, now);
	if (!plan.balance) return null;
	return {
		plan,
		base: { amount: plan.balance.amount, asOf: plan.balance.asOf },
		outstanding: await listOutstanding(db, ownerId, plan.items),
		marks: await standingPaidMarks(db, ownerId, plan.items, plan.settings.timeZone),
		readAt: (await ensureAccount(db, ownerId)).balanceSavedAt,
		parts: await listPaidParts(db, ownerId, plan.items, plan.settings.timeZone),
		carryAnswers: await listCarryAnswers(db, ownerId, plan.items)
	};
}

/** The pay scheduled since the balance, and its total: what step 1 offers to confirm. */
export function scheduledPay(ctx: Context): { total: Minor; lines: Occurrence[] } {
	const lines = incomeDueSince(ctx.plan.items, ctx.plan.overrides, ctx.base.asOf, ctx.plan.today);
	return { total: sum(lines.map((o) => o.amount)), lines };
}

/**
 * The payments since the balance, split: those to ask about, those paid early (shown answered, or
 * only taken off the balance), and the ones to subtract. `missed` is this update's "did not go out"
 * answers: such a payment is not early and is asked and reserved as ever (owner's answer Q2).
 */
export function paymentsOf(
	ctx: Context,
	missed?: ReadonlySet<string>,
	/** When this update's own balance was read: an early payment made after it is the next update's. */
	todayReadAt?: string | null
) {
	return paymentsSince({
		items: ctx.plan.items,
		overrides: ctx.plan.overrides,
		since: ctx.base.asOf,
		today: ctx.plan.today,
		marks: ctx.marks,
		sinceReadAt: ctx.readAt,
		todayReadAt,
		missed,
		paidParts: ctx.parts,
		carryAnswers: ctx.carryAnswers
	});
}

/**
 * Every payment step 4 asks about: those due since the balance, those still owed from before this
 * phase, and each unpaid amount that stands on its own (a line of its own, answered by re-answering
 * the payment it came from). An unpaid amount whose source payment is itself asked in this update is
 * not asked twice: that payment's own answer settles it.
 */
export function paymentLines(ctx: Context, missed?: ReadonlySet<string>): PaymentLine[] {
	const result = paymentsOf(ctx, missed);
	const seen = new Set<string>();
	const lines: PaymentLine[] = [];
	for (const o of ctx.outstanding) {
		const key = occurrenceKey(o.itemId, o.originalDate);
		seen.add(key);
		lines.push({ key, occurrence: o, carried: true });
	}
	for (const { full, paidSoFar, carriedIn, carriedFrom, ...o } of result.asked) {
		const key = occurrenceKey(o.itemId, o.originalDate);
		if (seen.has(key)) continue;
		seen.add(key);
		lines.push({
			key,
			occurrence: o,
			carried: false,
			...(full !== undefined ? { full } : {}),
			...(paidSoFar !== undefined ? { paidSoFar } : {}),
			...(carriedIn !== undefined ? { carriedIn } : {}),
			...(carriedFrom !== undefined ? { carriedFrom } : {})
		});
	}
	const held = new Set<string>();
	for (const h of result.carries) {
		const key = carryLineKey(h.source);
		// Asked again in this update, the payment's own answer settles what it carried: not asked twice.
		if (held.has(key) || seen.has(occurrenceKey(h.source.itemId, h.source.originalDate))) continue;
		held.add(key);
		lines.push({
			key,
			carried: false,
			held: h,
			occurrence: {
				itemId: h.itemId,
				kind: h.kind,
				name: h.name,
				date: h.source.originalDate,
				amount: h.amount,
				originalDate: h.source.originalDate
			}
		});
	}
	return lines.sort(
		(a, b) =>
			(a.occurrence.date < b.occurrence.date
				? -1
				: a.occurrence.date > b.occurrence.date
					? 1
					: 0) || (a.key < b.key ? -1 : 1)
	);
}

export type EarlyLine = { key: string; line: PaidEarlyLine };

/** The payments of this update paid early: already answered, needing no answer. */
export function earlyLines(ctx: Context, missed?: ReadonlySet<string>): EarlyLine[] {
	return paymentsOf(ctx, missed)
		.paidEarly.filter((l) => l.inWindow)
		.map((line) => ({
			key: occurrenceKey(line.occurrence.itemId, line.occurrence.originalDate),
			line
		}));
}

/** The parts of this update paid early: already counted, needing no answer. */
export function partLines(
	ctx: Context,
	missed?: ReadonlySet<string>
): { key: string; line: PartLine }[] {
	return paymentsOf(ctx, missed)
		.parts.filter((l) => l.inWindow)
		.map((line) => ({
			key: occurrenceKey(line.occurrence.itemId, line.occurrence.originalDate),
			line
		}));
}

const payLanded = (row: CheckInRow): Minor => minor(row.payLanded ? (row.payAmountMinor ?? 0) : 0);

export type SavedRow = typeof paymentConfirmation.$inferSelect;

/** The rows saved for this check-in's payments, by `itemId|originalDate`. */
export async function savedRows(
	db: Db,
	ownerId: number,
	checkInId: number
): Promise<Map<string, SavedRow>> {
	const out = new Map<string, SavedRow>();
	const saved = await db
		.select({ pc: paymentConfirmation })
		.from(paymentConfirmation)
		.innerJoin(checkIn, eq(checkIn.id, paymentConfirmation.checkInId))
		.where(and(eq(paymentConfirmation.checkInId, checkInId), eq(checkIn.ownerId, ownerId)));
	for (const { pc } of saved) {
		if (pc.status === 'paid' || pc.status === 'missed') {
			out.set(occurrenceKey(String(pc.itemId), pc.originalDate), pc);
		}
	}
	return out;
}

/** What each finished check-in paid on unpaid lines, by check-in id: for the history. */
export async function finishedCarryRows(
	db: Db,
	ownerId: number
): Promise<Map<number, { itemId: number; sourceDate: string; amountMinor: number }[]>> {
	const out = new Map<number, { itemId: number; sourceDate: string; amountMinor: number }[]>();
	const rows = await db
		.select({ pay: carryPayment })
		.from(carryPayment)
		.innerJoin(checkIn, eq(checkIn.id, carryPayment.checkInId))
		.where(and(eq(checkIn.ownerId, ownerId), isNotNull(checkIn.finishedAt)))
		.orderBy(carryPayment.id);
	for (const { pay } of rows) {
		const list = out.get(pay.checkInId);
		if (list) list.push(pay);
		else out.set(pay.checkInId, [pay]);
	}
	return out;
}

/** The answers of every finished check-in, by check-in id: for the history of what went on. */
export async function finishedAnswerRows(
	db: Db,
	ownerId: number
): Promise<Map<number, SavedRow[]>> {
	const out = new Map<number, SavedRow[]>();
	const rows = await db
		.select({ pc: paymentConfirmation })
		.from(paymentConfirmation)
		.innerJoin(checkIn, eq(checkIn.id, paymentConfirmation.checkInId))
		.where(and(eq(checkIn.ownerId, ownerId), isNotNull(checkIn.finishedAt)))
		.orderBy(paymentConfirmation.id);
	for (const { pc } of rows) {
		const list = out.get(pc.checkInId);
		if (list) list.push(pc);
		else out.set(pc.checkInId, [pc]);
	}
	return out;
}

/** What a saved row says about an ordinary line: paid, a part (stored as `missed` with an amount), or not paid. */
const choiceOfRow = (row: SavedRow): PaymentChoice =>
	row.status === 'paid'
		? 'paid'
		: row.paidMinor !== null
			? { part: minor(row.paidMinor) }
			: 'missed';

/**
 * The answers saved for this check-in's payments, by occurrence key. A part answer is `{ part }`; for
 * a line that stands on its own, `{ part }` is the total paid on the payment it came from. See
 * `savedChoices` for the answers as the lines of the step read them.
 */
export async function savedAnswers(
	db: Db,
	ownerId: number,
	checkInId: number
): Promise<Map<string, PaymentChoice>> {
	return new Map(
		[...(await savedRows(db, ownerId, checkInId))].map(([key, row]) => [key, choiceOfRow(row)])
	);
}

/** What this check-in paid on each unpaid line, by `itemId|sourceDate` of the payment it came out of. */
export async function savedCarryPayments(
	db: Db,
	ownerId: number,
	checkInId: number
): Promise<Map<string, number>> {
	const rows = await db
		.select({ pay: carryPayment })
		.from(carryPayment)
		.innerJoin(checkIn, eq(checkIn.id, carryPayment.checkInId))
		.where(and(eq(carryPayment.checkInId, checkInId), eq(checkIn.ownerId, ownerId)));
	return new Map(
		rows.map(({ pay }) => [occurrenceKey(String(pay.itemId), pay.sourceDate), pay.amountMinor])
	);
}

/**
 * What the saved answers say about one line. An unpaid line reads its own `carry_payment` row: 0 is
 * "not paid", its whole amount "paid", anything else a part (a row for more than is held now reads
 * as a part that no longer fits, which the finish treats as changed).
 */
function choiceFor(
	line: PaymentLine,
	rows: ReadonlyMap<string, SavedRow>,
	carryPaid: ReadonlyMap<string, number>
): PaymentChoice | undefined {
	if (!line.held) {
		const row = rows.get(line.key);
		return row ? choiceOfRow(row) : undefined;
	}
	const paid = carryPaid.get(occurrenceKey(line.held.source.itemId, line.held.source.originalDate));
	if (paid === undefined) return undefined;
	if (paid === 0) return 'missed';
	return paid === line.held.amount ? 'paid' : { part: minor(paid) };
}

/** The lines of a check-in's payments step as its saved answers shape them. */
export async function savedLines(
	db: Db,
	ownerId: number,
	ctx: Context,
	checkInId: number
): Promise<{ lines: PaymentLine[]; choices: Map<string, PaymentChoice> }> {
	const rows = await savedRows(db, ownerId, checkInId);
	const carryPaid = await savedCarryPayments(db, ownerId, checkInId);
	// "Did not go out" on a payment paid early outranks the mark: it becomes a line to answer.
	const missed = new Set(
		[...rows].filter(([, r]) => r.status === 'missed' && r.paidMinor === null).map(([k]) => k)
	);
	const lines = paymentLines(ctx, missed);
	const choices = new Map<string, PaymentChoice>();
	for (const line of lines) {
		const choice = choiceFor(line, rows, carryPaid);
		if (choice !== undefined) choices.set(line.key, choice);
	}
	return { lines, choices };
}

// ---- Writing: one function per step ----

export class CheckInError extends Error {}

/**
 * Starts a check-in, or returns the one already under way. Under the owner lock, so two taps on
 * "Start" cannot both find none and open two (a partial unique index backs this up).
 */
export async function startCheckIn(db: Db, ownerId: number, now: Date): Promise<CheckInRow> {
	return db.transaction(async (tx) => {
		await lockOwner(tx, ownerId);
		const open = await getOpenCheckIn(tx, ownerId);
		if (open) return open;
		const ctx = await checkInContext(tx, ownerId, now);
		if (!ctx) throw new CheckInError('There is no balance for a payday update yet.');
		const [row] = await tx
			.insert(checkIn)
			.values({ ownerId, startedAt: nowIso(now), currentStep: 'pay', asOf: ctx.plan.today })
			.returning();
		return row;
	});
}

/** Throws unless the check-in is open and at one of the steps. */
async function openAt(
	db: Db,
	ownerId: number,
	id: number,
	...steps: CheckInStep[]
): Promise<CheckInRow> {
	const row = await readCheckIn(db, ownerId, id);
	if (!row || row.finishedAt !== null) throw new CheckInError('This payday update is not open.');
	if (!steps.includes(stepOf(row))) throw new CheckInError('This step is not the current one.');
	return row;
}

/**
 * Runs one step of a check-in as a unit. The owner lock comes first and the check-in is read AFTER
 * it, inside the transaction, so a double tap (or two devices) waits its turn and then finds the
 * step already done: it gets the same "not the current one" refusal as any out-of-turn post, which
 * the page turns into a redirect, and writes nothing.
 */
async function inStep<T>(
	db: Db,
	ownerId: number,
	id: number,
	steps: CheckInStep[],
	run: (tx: Db, row: CheckInRow) => Promise<T>
): Promise<T> {
	return db.transaction(async (tx) => {
		await lockOwner(tx, ownerId);
		const row = await openAt(tx, ownerId, id, ...steps);
		return run(tx, row);
	});
}

/**
 * Moves the check-in on from `from`. The update only lands on a check-in that is still open and
 * still at `from`; no row means someone else got there first, which is the double-tap path.
 */
async function setStep(
	tx: Db,
	id: number,
	from: CheckInStep,
	to: CheckInStep,
	extra: Partial<CheckInRow> = {}
): Promise<void> {
	const moved = await tx
		.update(checkIn)
		.set({ ...extra, currentStep: to })
		.where(and(eq(checkIn.id, id), eq(checkIn.currentStep, from), isNull(checkIn.finishedAt)))
		.returning({ id: checkIn.id });
	if (moved.length === 0) throw new CheckInError('This step is not the current one.');
}

export async function savePay(
	db: Db,
	ownerId: number,
	id: number,
	answer: PayAnswer
): Promise<void> {
	await inStep(db, ownerId, id, ['pay'], (tx) =>
		setStep(tx, id, 'pay', 'balance', {
			payLanded: answer.landed,
			payAmountMinor: answer.amount
		})
	);
}

/**
 * Saves the balance and works out, for now, what was spent. Until step 4 says which payments went
 * out, every payment due since the last balance is assumed paid, and a payment still owed from
 * before is assumed not.
 */
export async function saveBalanceStep(
	db: Db,
	ownerId: number,
	id: number,
	now: Date,
	balance: Minor
): Promise<void> {
	await inStep(db, ownerId, id, ['balance'], async (tx, row) => {
		const ctx = await checkInContext(tx, ownerId, now);
		if (!ctx) throw new CheckInError('There is no balance for a payday update yet.');
		// Until step 4, every payment due is assumed paid, and so is one paid early in the window.
		const { asked, subtracted } = paymentsOf(ctx, undefined, nowIso(now));
		const expected = expectedBalance({
			base: ctx.base,
			payLanded: payLanded(row),
			paid: [...asked, ...subtracted]
		});
		// Put into goals since the last balance (ADR-0032): moved to savings, so it left the account
		// without being spent. Read now, with the bank figure, which it is already out of.
		const saved = (await countingDeposits(tx, ownerId)).total;
		await setStep(tx, id, 'balance', 'spending', {
			balanceMinor: balance,
			// The moment the bank figure was read: finishing stamps the account's balance with it.
			balanceReadAt: nowIso(now),
			expectedMinor: expected,
			savedMinor: saved > 0 ? saved : null,
			spentMinor: sub(spentSince(expected, balance), saved),
			asOf: ctx.plan.today
		});
	});
}

export async function acknowledgeSpending(db: Db, ownerId: number, id: number): Promise<void> {
	await inStep(db, ownerId, id, ['spending'], (tx) => setStep(tx, id, 'spending', 'payments'));
}

/** What the owner must be told when the payments changed under the answers they gave. */
export const ANSWERS_CHANGED = 'Something changed since you answered. Check the payments again.';

type CarryRow = { itemId: number; sourceDate: CalDate; amountMinor: Minor };

type AnswerRow = {
	itemId: number;
	originalDate: CalDate;
	dueDate: string;
	amountMinor: Minor;
	status: 'paid' | 'missed';
	paidMinor: Minor | null;
};

/** How much of a line went out now: all that was asked, the part, or nothing. */
const paidNowOf = (line: PaymentLine, choice: PaymentChoice): Minor =>
	minor(choice === 'paid' ? line.occurrence.amount : choice === 'missed' ? 0 : choice.part);

/** Whether a part is a whole amount above zero and below what is asked on the line. */
const partFits = (line: PaymentLine, choice: PaymentChoice): boolean =>
	typeof choice !== 'object' ||
	(Number.isSafeInteger(choice.part) && choice.part > 0 && choice.part < line.occurrence.amount);

/**
 * The rows an update's answers become, and the balance they leave expected. Amounts come from the
 * lines the server works out, never from the form. An ordinary line stores what it asked (`left`) and
 * every such row carries (ADR-0034). An unpaid line on its own stores one `carry_payment` row for what
 * was paid on it now (0 for "not paid"); it never touches the answer it settles.
 */
function settle(
	ctx: Context,
	row: CheckInRow,
	lines: readonly PaymentLine[],
	choices: ReadonlyMap<string, PaymentChoice>
): { rows: AnswerRow[]; carryRows: CarryRow[]; expected: Minor } {
	const rows: AnswerRow[] = [];
	const carryRows: CarryRow[] = [];
	const paid: { amount: Minor }[] = [];
	for (const line of lines) {
		const choice = choices.get(line.key)!;
		const o = line.occurrence;
		const now = paidNowOf(line, choice);
		paid.push({ amount: now });
		if (line.held) {
			carryRows.push({
				itemId: Number(line.held.source.itemId),
				sourceDate: line.held.source.originalDate,
				amountMinor: now
			});
			continue;
		}
		rows.push({
			itemId: Number(o.itemId),
			originalDate: o.originalDate,
			dueDate: o.date,
			amountMinor: o.amount,
			status: choice === 'paid' ? 'paid' : 'missed',
			paidMinor: typeof choice === 'object' ? choice.part : null
		});
	}
	const missed = new Set([...choices].filter(([, v]) => v === 'missed').map(([k]) => k));
	// Payments paid early need no answer; they come off the balance too (never twice): whole marks
	// and parts, as the engine says.
	const { subtracted } = paymentsOf(ctx, missed, row.balanceReadAt);
	const expected = expectedBalance({
		base: ctx.base,
		payLanded: payLanded(row),
		paid: [...paid, ...subtracted]
	});
	return { rows, carryRows, expected };
}

/**
 * Saves which payments went out, then settles the expected balance and the spending on those
 * answers. A payment confirmed paid leaves the account; one marked missed has not, and stays
 * reserved until a later check-in confirms it. A part leaves the account in part, and what is
 * unpaid goes on to the item's next payment.
 */
export async function savePayments(
	db: Db,
	ownerId: number,
	id: number,
	now: Date,
	answers: ReadonlyMap<string, PaymentChoice>
): Promise<void> {
	await inStep(db, ownerId, id, ['payments'], async (tx, row) => {
		const ctx = await checkInContext(tx, ownerId, now);
		if (!ctx) throw new CheckInError('There is no balance for a payday update yet.');
		// "Did not go out" on a payment paid early outranks the mark: it becomes a line to answer.
		const missed = new Set([...answers].filter(([, v]) => v === 'missed').map(([k]) => k));
		const lines = paymentLines(ctx, missed);
		const choices = new Map<string, PaymentChoice>();
		for (const line of lines) {
			const choice = answers.get(line.key);
			if (choice === undefined) throw new CheckInError('Every payment needs an answer.');
			// A part is checked again against what is left now, not what the form was shown.
			if (!partFits(line, choice)) throw new CheckInError(ANSWERS_CHANGED);
			choices.set(line.key, choice);
		}
		const settled = settle(ctx, row, lines, choices);

		await tx.delete(paymentConfirmation).where(eq(paymentConfirmation.checkInId, id));
		await tx.delete(carryPayment).where(eq(carryPayment.checkInId, id));
		for (const r of settled.rows) {
			await tx.insert(paymentConfirmation).values({ checkInId: id, ...r, carries: true });
		}
		for (const r of settled.carryRows) {
			await tx.insert(carryPayment).values({ ownerId, checkInId: id, ...r });
		}
		// Loans come next, when there are any to confirm; their balances are saved with that step.
		await setStep(
			tx,
			id,
			'payments',
			(await listLoans(tx, ownerId)).length > 0 ? 'loans' : 'finish',
			{
				expectedMinor: settled.expected,
				spentMinor: sub(
					spentSince(settled.expected, minor(row.balanceMinor ?? 0)),
					minor(row.savedMinor ?? 0)
				)
			}
		);
	});
}

/**
 * Whether the payments differ from what the saved answers were worked out on: a part added on another
 * phone, a payment moved. The saved rows are rebuilt from the lines as they are now and compared
 * with what is stored, and the expected balance with the one the answers produced.
 */
async function answersChanged(
	tx: Db,
	ownerId: number,
	id: number,
	ctx: Context,
	row: CheckInRow
): Promise<boolean> {
	const { lines, choices } = await savedLines(tx, ownerId, ctx, id);
	const saved = await savedRows(tx, ownerId, id);
	if (choices.size !== lines.length) return true;
	if (lines.some((l) => !partFits(l, choices.get(l.key)!))) return true;
	const settled = settle(ctx, row, lines, choices);
	const savedCarry = await savedCarryPayments(tx, ownerId, id);
	if (
		saved.size !== settled.rows.length ||
		savedCarry.size !== settled.carryRows.length ||
		settled.expected !== row.expectedMinor
	) {
		return true;
	}
	if (
		settled.carryRows.some(
			(r) => savedCarry.get(occurrenceKey(String(r.itemId), r.sourceDate)) !== r.amountMinor
		)
	) {
		return true;
	}
	return settled.rows.some((r) => {
		const had = saved.get(occurrenceKey(String(r.itemId), r.originalDate));
		return (
			!had ||
			had.amountMinor !== r.amountMinor ||
			had.status !== r.status ||
			had.paidMinor !== r.paidMinor
		);
	});
}

/**
 * The account's own spending: what should be there, less what is, less what was moved to savings for
 * goals (ADR-0032). Card purchases come on top.
 */
const accountSpent = (row: CheckInRow): Minor =>
	sub(
		spentSince(minor(row.expectedMinor ?? 0), minor(row.balanceMinor ?? 0)),
		minor(row.savedMinor ?? 0)
	);

/** Spending that went on a card and never touched the account: the part of `spent` above it. */
export const cardSpentOf = (row: CheckInRow): Minor =>
	minor(Math.max(0, (row.spentMinor ?? 0) - accountSpent(row)));

/** Each open loan's expected balance, given the payment answers saved so far. */
export async function loanLines(
	db: Db,
	ownerId: number,
	ctx: Context,
	checkInId: number
): Promise<LoanExpectation[]> {
	const { lines, choices } = await savedLines(db, ownerId, ctx, checkInId);
	return loanExpectations(
		db,
		ownerId,
		ctx.plan,
		choices,
		ctx.outstanding,
		new Map(
			lines.map((l) => [
				l.key,
				{ itemId: l.occurrence.itemId, amount: l.occurrence.amount, held: l.held !== undefined }
			])
		)
	);
}

/**
 * Saves each loan's confirmed balance (zero is allowed) against this check-in. A credit card that
 * grew past its expected balance means purchases, and those are added to what was spent: they never
 * touched the account, so the account alone cannot show them. The loans themselves take the new
 * balances only when the check-in is saved, so stopping it leaves them as they were.
 */
export async function saveLoans(
	db: Db,
	ownerId: number,
	id: number,
	now: Date,
	answers: ReadonlyMap<number, Minor>
): Promise<void> {
	await inStep(db, ownerId, id, ['loans'], async (tx, row) => {
		const ctx = await checkInContext(tx, ownerId, now);
		if (!ctx) throw new CheckInError('There is no balance for a payday update yet.');
		const lines = await loanLines(tx, ownerId, ctx, id);
		for (const line of lines) {
			if (!answers.has(Number(line.loan.id))) throw new CheckInError('Every loan needs a balance.');
		}
		let purchases = minor(0);
		for (const line of lines) {
			if (line.loan.type === 'credit-card') {
				purchases = add(
					purchases,
					cardPurchases(answers.get(Number(line.loan.id))!, line.expected)
				);
			}
		}
		await tx.delete(loanBalance).where(eq(loanBalance.checkInId, id));
		for (const line of lines) {
			await tx.insert(loanBalance).values({
				loanId: Number(line.loan.id),
				checkInId: id,
				asOf: ctx.plan.today,
				balanceMinor: answers.get(Number(line.loan.id))!,
				source: 'check-in',
				// The lender's figure is read now, at this step: marks made before it are in the figure.
				readAt: now.toISOString()
			});
		}
		await setStep(tx, id, 'loans', 'finish', { spentMinor: add(accountSpent(row), purchases) });
	});
}

/**
 * Saves the check-in, its duration, and the new balance on the account, dated today. When the
 * payments changed since they were answered it saves nothing and returns the check-in, unfinished,
 * back at the payments step (`finishedAt` is null).
 */
export async function finishCheckIn(
	db: Db,
	ownerId: number,
	id: number,
	now: Date
): Promise<CheckInRow> {
	return inStep(db, ownerId, id, ['finish'], async (tx, row) => {
		const ctx = await checkInContext(tx, ownerId, now);
		if (!ctx || row.balanceMinor === null)
			throw new CheckInError('This payday update has no balance.');
		// Under the lock, rebuilt from the payments as they are now: a part added on another phone since
		// the answers were given means they no longer say what they said, so back to the payments.
		if (await answersChanged(tx, ownerId, id, ctx, row)) {
			// Cleared, so nothing stays ticked for an amount that is no longer what is owed.
			await tx.delete(paymentConfirmation).where(eq(paymentConfirmation.checkInId, id));
			await tx.delete(carryPayment).where(eq(carryPayment.checkInId, id));
			await setStep(tx, id, 'finish', 'payments');
			return (await readCheckIn(tx, ownerId, id))!;
		}
		const started = Date.parse(row.startedAt);
		const seconds = Math.max(0, Math.round((now.getTime() - started) / 1000));
		// Before the balance is saved: from then on these expenses no longer count (ADR-0012).
		const logged = await countingExpenses(tx, ownerId);
		const finished = await tx
			.update(checkIn)
			.set({
				loggedMinor: logged.expenses.length > 0 ? logged.total : null,
				finishedAt: nowIso(now),
				durationSeconds: seconds,
				currentStep: 'done',
				asOf: ctx.plan.today
			})
			.where(and(eq(checkIn.id, id), eq(checkIn.currentStep, 'finish'), isNull(checkIn.finishedAt)))
			.returning({ id: checkIn.id });
		if (finished.length === 0) throw new CheckInError('This step is not the current one.');
		// Read at the balance step, not now: an expense logged since then is not in this balance.
		const readAt = row.balanceReadAt ? new Date(row.balanceReadAt) : now;
		await setBalance(tx, ownerId, minor(row.balanceMinor!), ctx.plan.today, readAt);
		await applyCheckInBalances(tx, ownerId, id, ctx.plan.today);
		return (await readCheckIn(tx, ownerId, id))!;
	});
}

/** Goes back one step to change an answer. Nothing already saved is lost. */
export async function goBack(db: Db, ownerId: number, id: number): Promise<void> {
	await inStep(
		db,
		ownerId,
		id,
		['balance', 'spending', 'payments', 'loans', 'finish'],
		async (tx, row) => {
			const from = stepOf(row);
			let previous = CHECKIN_STEPS[CHECKIN_STEPS.indexOf(from) - 1];
			// With no loans there was no loans step to come back to.
			if (previous === 'loans' && (await listLoans(tx, ownerId)).length === 0)
				previous = 'payments';
			await setStep(tx, id, from, previous);
		}
	);
}

/** Throws a check-in away before it is finished. */
export async function discardCheckIn(db: Db, ownerId: number, id: number): Promise<void> {
	await db.transaction(async (tx) => {
		await lockOwner(tx, ownerId);
		const row = await readCheckIn(tx, ownerId, id);
		if (!row || row.finishedAt !== null) return;
		await tx.delete(paymentConfirmation).where(eq(paymentConfirmation.checkInId, id));
		await tx.delete(carryPayment).where(eq(carryPayment.checkInId, id));
		await discardCheckInBalances(tx, ownerId, id);
		await tx.delete(checkIn).where(eq(checkIn.id, id));
	});
}
