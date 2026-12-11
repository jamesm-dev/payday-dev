/**
 * Reading and writing the owner's money: the account and its balance, the schedule, and the
 * overrides. Rows map to the pure domain's `Item`, `Rule` and `Override` and back; a row that cannot
 * map (a rule with no anchor, a kind nobody wrote) throws rather than guessing, because a number
 * built on a guess is worse than no number.
 */
import { error } from '@sveltejs/kit';
import { and, asc, eq, inArray, isNotNull } from 'drizzle-orm';
import { ledger, leftOn } from '#lib/domain/carry.ts';
import { parseCalDate, todayIn, type CalDate } from '#lib/domain/dates.ts';
import { minor, type Minor } from '#lib/domain/money.ts';
import { groupKey } from '#lib/domain/paycheckList.ts';
import { earlyPayments } from '#lib/domain/safeToSpend.ts';
import {
	expand,
	type CarryAnswer,
	type Item,
	type Occurrence,
	type Override,
	type PaidMark,
	type PaidPart,
	type Rule
} from '#lib/domain/schedule.ts';
import { dateText, moneyText } from '#lib/format.ts';
import { lockOwner, OWNER_GONE } from '#lib/server/db/lock.ts';
import type { Db } from '#lib/server/db/open.ts';
import {
	account,
	carryPayment,
	checkIn,
	occurrenceOverride,
	owner,
	paidMark,
	paidPart,
	paymentConfirmation,
	scheduleItem
} from '#lib/server/db/schema.ts';
import { occurrenceKey } from './checkinForm.ts';
import { countingExpenses, type ExpenseRow } from './expenses.ts';
import { countingDeposits } from './goalDeposits.ts';
import { TagRefused, setItemTags, tagIdsFor } from './tags.ts';
import { isKind, isRepeat, type OverrideInput } from './validate.ts';

type ItemRow = typeof scheduleItem.$inferSelect;
type OverrideRow = typeof occurrenceOverride.$inferSelect;

/** The setup steps in order; `null` in the database means setup is finished. */
export const SETUP_STEPS = [
	'welcome',
	'region',
	'pay',
	'balance',
	'bills',
	'loans',
	'done'
] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];
export const isSetupStep = (v: unknown): v is SetupStep => SETUP_STEPS.includes(v as SetupStep);

export function rowToRule(
	row: Pick<ItemRow, 'ruleKind' | 'ruleAnchor' | 'ruleDay'> & { ruleDay2?: number | null }
): Rule {
	if (!isRepeat(row.ruleKind)) throw new Error(`Unknown repeat rule: ${row.ruleKind}`);
	if (row.ruleKind === 'twiceMonthly') {
		const { ruleDay: day, ruleDay2: day2 } = row;
		const whole = (n: number | null | undefined): n is number =>
			n !== null && n !== undefined && Number.isInteger(n) && n >= 1 && n <= 31;
		if (!whole(day) || !whole(day2) || day >= day2 || day >= 28) {
			throw new Error(`Twice-a-month rule has bad days: ${day}, ${day2}`);
		}
		return { kind: 'twiceMonthly', day, day2 };
	}
	if (row.ruleKind === 'monthly') {
		const day = row.ruleDay;
		if (day === null || !Number.isInteger(day) || day < 1 || day > 31) {
			throw new Error(`Monthly rule has a bad day: ${day}`);
		}
		return { kind: 'monthly', day };
	}
	if (row.ruleAnchor === null) throw new Error(`A ${row.ruleKind} rule needs an anchor date`);
	return { kind: row.ruleKind, anchor: parseCalDate(row.ruleAnchor) };
}

export function ruleToColumns(
	rule: Rule
): Pick<ItemRow, 'ruleKind' | 'ruleAnchor' | 'ruleDay' | 'ruleDay2'> {
	if (rule.kind === 'monthly') {
		return { ruleKind: 'monthly', ruleAnchor: null, ruleDay: rule.day, ruleDay2: null };
	}
	if (rule.kind === 'twiceMonthly') {
		return { ruleKind: 'twiceMonthly', ruleAnchor: null, ruleDay: rule.day, ruleDay2: rule.day2 };
	}
	return { ruleKind: rule.kind, ruleAnchor: rule.anchor, ruleDay: null, ruleDay2: null };
}

export function rowToItem(row: ItemRow): Item {
	if (!isKind(row.kind)) throw new Error(`Unknown item kind: ${row.kind}`);
	const startsOn = parseCalDate(row.startsOn);
	const endsOn = row.endsOn === null ? undefined : parseCalDate(row.endsOn);
	if (endsOn !== undefined && endsOn < startsOn) {
		throw new Error(`Item ${row.id} ends before it starts`);
	}
	return {
		id: String(row.id),
		kind: row.kind,
		name: row.name,
		amount: minor(row.amountMinor),
		rule: rowToRule(row),
		startsOn,
		...(endsOn === undefined ? {} : { endsOn }),
		...(row.groupName === null ? {} : { group: row.groupName }),
		...(row.optional ? { optional: true } : {}),
		...(row.isMainPay ? { main: true as const } : {})
	};
}

/**
 * The schedule columns. The group and the optional mark are left out: only `setItemLabels` writes
 * them. So is the main-pay flag: only `addItem` sets it, and a rhythm change is its own writer.
 */
export function itemToRow(item: Omit<Item, 'id'>) {
	return {
		kind: item.kind,
		name: item.name,
		amountMinor: item.amount,
		...ruleToColumns(item.rule),
		startsOn: item.startsOn,
		endsOn: item.endsOn ?? null
	};
}

export function rowToOverride(row: OverrideRow): Override {
	const base = { itemId: String(row.itemId), originalDate: parseCalDate(row.originalDate) };
	if (row.action === 'skip') return { ...base, action: 'skip' };
	if (row.action !== 'change') throw new Error(`Unknown override action: ${row.action}`);
	return {
		...base,
		action: 'change',
		...(row.newDate === null ? {} : { date: parseCalDate(row.newDate) }),
		...(row.newAmountMinor === null ? {} : { amount: minor(row.newAmountMinor) })
	};
}

export function overrideToRow(itemId: number, input: OverrideInput) {
	return input.action === 'skip'
		? {
				itemId,
				originalDate: input.originalDate,
				action: 'skip',
				newDate: null,
				newAmountMinor: null
			}
		: {
				itemId,
				originalDate: input.originalDate,
				action: 'change',
				newDate: input.date ?? null,
				newAmountMinor: input.amount ?? null
			};
}

// ---- The owner ----

export type OwnerSettings = {
	currency: string | null;
	timeZone: string | null;
	/** `null` once first-run setup is finished. */
	setupStep: SetupStep | null;
};

export async function getOwner(db: Db, ownerId: number): Promise<OwnerSettings> {
	const [row] = await db.select().from(owner).where(eq(owner.id, ownerId));
	// A request for an account that was deleted meanwhile (or a stale cookie) is signed out, not a 500.
	if (!row) error(401, OWNER_GONE);
	if (row.setupStep !== null && !isSetupStep(row.setupStep)) {
		throw new Error(`Unknown setup step: ${row.setupStep}`);
	}
	return { currency: row.currency, timeZone: row.timeZone, setupStep: row.setupStep };
}

export async function saveRegion(
	db: Db,
	ownerId: number,
	currency: string,
	timeZone: string
): Promise<void> {
	await db.update(owner).set({ currency, timeZone }).where(eq(owner.id, ownerId));
}

export async function setSetupStep(db: Db, ownerId: number, step: SetupStep | null): Promise<void> {
	await db.update(owner).set({ setupStep: step }).where(eq(owner.id, ownerId));
}

/** "Today" is the date it is in the owner's time zone; UTC until they have chosen one. */
export function ownerToday(settings: OwnerSettings, now: Date): CalDate {
	return todayIn(settings.timeZone ?? 'UTC', now);
}

// ---- The account and its balance ----

export type Balance = { amount: Minor; asOf: CalDate } | null;

/** The owner's one account, created on first use. */
export async function ensureAccount(db: Db, ownerId: number) {
	const find = async (from: Db) =>
		(await from.select().from(account).where(eq(account.ownerId, ownerId)))[0];
	const existing = await find(db);
	if (existing) return existing;
	// Two requests can both find no account at once; the owner lock makes the second wait, then see
	// the first one's account instead of adding another.
	return db.transaction(async (tx) => {
		await lockOwner(tx, ownerId);
		const again = await find(tx);
		if (again) return again;
		const [row] = await tx.insert(account).values({ ownerId, name: 'Main account' }).returning();
		return row;
	});
}

export async function getBalance(db: Db, ownerId: number): Promise<Balance> {
	const row = await ensureAccount(db, ownerId);
	if (row.balanceMinor === null || row.balanceAsOf === null) return null;
	return { amount: minor(row.balanceMinor), asOf: parseCalDate(row.balanceAsOf) };
}

/**
 * Saves the balance, with the moment it was saved (ADR-0012): an expense logged before that moment
 * is already in it. `now` defaults to the clock; the check-in passes its own.
 */
export async function setBalance(
	db: Db,
	ownerId: number,
	amount: Minor,
	asOf: CalDate,
	now: Date = new Date()
): Promise<void> {
	const row = await ensureAccount(db, ownerId);
	await db
		.update(account)
		.set({ balanceMinor: amount, balanceAsOf: asOf, balanceSavedAt: now.toISOString() })
		.where(eq(account.id, row.id));
}

// ---- The schedule ----

export async function listItems(db: Db, ownerId: number): Promise<Item[]> {
	const acct = await ensureAccount(db, ownerId);
	const rows = await db
		.select()
		.from(scheduleItem)
		.where(eq(scheduleItem.accountId, acct.id))
		.orderBy(scheduleItem.id);
	return rows.map(rowToItem);
}

export async function getItem(db: Db, ownerId: number, id: number): Promise<Item | null> {
	const acct = await ensureAccount(db, ownerId);
	const [row] = await db
		.select()
		.from(scheduleItem)
		.where(and(eq(scheduleItem.id, id), eq(scheduleItem.accountId, acct.id)));
	return row ? rowToItem(row) : null;
}

export async function addItem(
	db: Db,
	ownerId: number,
	item: Omit<Item, 'id'>,
	options: { main?: boolean } = {}
): Promise<Item> {
	if (options.main && item.kind !== 'income') throw new RangeError('Only pay can be the main pay');
	// Under the owner lock: an account deleted while this waited gets no item added to it.
	return db.transaction(async (tx) => {
		await lockOwner(tx, ownerId);
		const acct = await ensureAccount(tx, ownerId);
		const [row] = await tx
			.insert(scheduleItem)
			.values({ accountId: acct.id, ...itemToRow(item), isMainPay: options.main === true })
			.returning();
		// A bill or loan payment starts with General, wherever it is added (ADR-0031): the form that
		// added it then sets the tags it was given. Pay carries none.
		if (item.kind !== 'income') {
			const general = await tagIdsFor(tx, ownerId, []);
			if (general.ok) await setItemTags(tx, row.id, general.ids);
		}
		return rowToItem(row);
	});
}

/**
 * The original dates of this item's standing whole early marks that `next` (the item as it would be
 * after an edit or a new end date) would leave no longer early: the payment would no longer exist.
 * A mark that is not early today (a label, or a payment already gone) is left alone. Only bills and
 * loan payments; pay is never paid early. Call under the owner lock (TSK-cbf998). The due date of a
 * payment is its change's date or its original date, which an edit of the item cannot move, so what
 * can go wrong is the payment vanishing: its original date no longer on the rule, or past the end.
 */
async function earlyMarksLeftBehind(
	tx: Db,
	ownerId: number,
	current: Item,
	next: Item
): Promise<CalDate[]> {
	if (current.kind === 'income') return [];
	const settings = await getOwner(tx, ownerId);
	const marks = await standingPaidMarks(tx, ownerId, [current], settings.timeZone);
	if (marks.length === 0) return [];
	const overrides = await listOverrides(tx, ownerId, [current]);
	const lost: CalDate[] = [];
	for (const m of marks) {
		const held = overrides.find((o) => o.originalDate === m.originalDate);
		const due = held?.action === 'change' && held.date ? held.date : m.originalDate;
		const now = expand([current], overrides, due, due).find(
			(o) => o.originalDate === m.originalDate
		);
		if (!now || m.paidOn >= now.date) continue;
		if (!expand([next], overrides, due, due).some((o) => o.originalDate === m.originalDate)) {
			lost.push(m.originalDate);
		}
	}
	return lost;
}

/** Why an edit of how a bill repeats was refused, in words ready to show. */
export const EDIT_REFUSED_EARLY =
	'A payment of this bill is marked paid early. Take that mark off first, then change how it repeats.';

/**
 * Replaces an item's fields. Its history (overrides) stays; it never deletes anything. Refused
 * (`ok: false`, `message` ready to show, nothing saved) when the edit would leave a standing whole
 * early mark of this item with no payment to count against (TSK-cbf998): its payment would no longer
 * exist under the new fields (an edit cannot move a due date: that is the change's date or the
 * original one). Otherwise the paid bill would count nowhere. The check and the write are one step under
 * the owner lock. `changed` is false when the owner has no such item.
 */
export async function updateItem(
	db: Db,
	ownerId: number,
	id: number,
	item: Omit<Item, 'id'>
): Promise<{ ok: true; changed: boolean } | { ok: false; message: string }> {
	return db.transaction(async (tx) => {
		await lockOwner(tx, ownerId);
		const current = await getItem(tx, ownerId, id);
		if (!current) return { ok: true as const, changed: false };
		if (
			(await earlyMarksLeftBehind(tx, ownerId, current, { ...item, id: current.id })).length > 0
		) {
			return { ok: false as const, message: EDIT_REFUSED_EARLY };
		}
		const acct = await ensureAccount(tx, ownerId);
		const changed = await tx
			.update(scheduleItem)
			.set({ ...itemToRow(item), updatedAt: new Date().toISOString() })
			.where(and(eq(scheduleItem.id, id), eq(scheduleItem.accountId, acct.id)))
			.returning({ id: scheduleItem.id });
		return { ok: true as const, changed: changed.length > 0 };
	});
}

/**
 * Why an end date was refused, in words ready to show. An end date is compared with a payment's
 * original (rule) date, so the message names the latest marked payment and the date to end on.
 */
export const END_REFUSED_EARLY = (originalDate: CalDate): string =>
	`The payment first due ${dateText(originalDate)} is marked paid early. End this bill on ${dateText(originalDate)} or later, so it still counts.`;

/**
 * Ends an item on a date, or brings it back with `null`. The row and its history stay. Refused
 * (`ok: false`, `message` ready to show, nothing saved) when the end date would leave a whole early
 * mark with no payment to count against (TSK-cbf998). `changed` is false when the owner has no such
 * item. Under the owner lock, in one transaction.
 */
export async function setItemEnd(
	db: Db,
	ownerId: number,
	id: number,
	endsOn: CalDate | null
): Promise<{ ok: true; changed: boolean } | { ok: false; message: string }> {
	return db.transaction(async (tx) => {
		await lockOwner(tx, ownerId);
		const item = await getItem(tx, ownerId, id);
		if (!item) return { ok: true as const, changed: false };
		if (endsOn !== null && endsOn < item.startsOn)
			throw new RangeError('An item cannot end before it starts');
		if (endsOn !== null) {
			const lost = await earlyMarksLeftBehind(tx, ownerId, item, { ...item, endsOn });
			if (lost.length > 0) {
				return { ok: false as const, message: END_REFUSED_EARLY(lost.sort().at(-1)!) };
			}
		}
		const acct = await ensureAccount(tx, ownerId);
		await tx
			.update(scheduleItem)
			.set({ endsOn, updatedAt: new Date().toISOString() })
			.where(and(eq(scheduleItem.id, id), eq(scheduleItem.accountId, acct.id)));
		return { ok: true as const, changed: true };
	});
}

export type ItemLabels = {
	group: string | null;
	optional: boolean;
	/**
	 * A bill's or loan payment's tags by name (ADR-0031): a new name becomes a tag, none gives
	 * General. Left out, the tags stay as they are; callers leave it out for pay.
	 */
	tags?: readonly string[];
};

/**
 * Sets an item's group, optional mark and tags, which nothing but the plan, the export and the
 * breakdown read. Inside the caller's transaction: setting tags takes the owner lock, as removing a
 * tag does. Throws `TagRefused` when new tags would pass the most a person keeps.
 */
export async function setItemLabels(
	db: Db,
	ownerId: number,
	id: number,
	labels: ItemLabels
): Promise<boolean> {
	if (labels.tags !== undefined) await lockOwner(db, ownerId);
	const acct = await ensureAccount(db, ownerId);
	const changed = await db
		.update(scheduleItem)
		.set({
			groupName: labels.group,
			optional: labels.optional,
			updatedAt: new Date().toISOString()
		})
		.where(and(eq(scheduleItem.id, id), eq(scheduleItem.accountId, acct.id)))
		.returning({ id: scheduleItem.id });
	if (changed.length === 0) return false;
	if (labels.tags !== undefined) {
		const found = await tagIdsFor(db, ownerId, labels.tags);
		if (!found.ok) throw new TagRefused(found.problem);
		await setItemTags(db, id, found.ids);
	}
	return true;
}

/** Every group name in use, once each, for the form's suggestions. */
export function listGroups(items: readonly Item[]): string[] {
	const byKey = new Map<string, string>();
	for (const item of items) {
		if (item.group && !byKey.has(groupKey(item.group))) byKey.set(groupKey(item.group), item.group);
	}
	return [...byKey.values()].sort((a, b) => a.localeCompare(b));
}

// ---- Paid marks ----

/**
 * Marks one payment paid, or takes the mark off. The item must be the owner's bill or loan payment.
 * Marking again a payment whose mark still stands (a stale page, a double tap) keeps the first
 * moment, so a balance read after it does not count the payment a second time; a mark a later
 * check-in answered is no longer standing, so marking it again is a new, later word.
 */
export async function setPaidMark(
	db: Db,
	ownerId: number,
	itemId: number,
	originalDate: CalDate,
	paid: boolean,
	now: Date,
	/** Paid from somewhere else than the account: paid, but nothing comes off the number. */
	fromElsewhere = false
): Promise<boolean> {
	return db.transaction(async (tx) => {
		await lockOwner(tx, ownerId);
		const item = await getItem(tx, ownerId, itemId);
		if (!item || item.kind === 'income') return false;
		if (paid) {
			const markedAt = now.toISOString();
			const [held] = await tx
				.select({ markedAt: paidMark.markedAt })
				.from(paidMark)
				.where(and(eq(paidMark.itemId, itemId), eq(paidMark.originalDate, originalDate)));
			if (held) {
				const answer = (await latestAnswers(tx, ownerId)).get(
					occurrenceKey(String(itemId), originalDate)
				);
				if (!answer || held.markedAt > answer.at) return true;
			}
			await tx
				.insert(paidMark)
				.values({ itemId, originalDate, markedAt, fromElsewhere })
				.onConflictDoUpdate({
					target: [paidMark.itemId, paidMark.originalDate],
					set: { markedAt, fromElsewhere }
				});
		} else {
			await tx
				.delete(paidMark)
				.where(and(eq(paidMark.itemId, itemId), eq(paidMark.originalDate, originalDate)));
		}
		return true;
	});
}

/** The occurrences marked paid from the plan: `itemId|originalDate` to when it was marked. */
export async function listPaidMarks(db: Db, items: readonly Item[]): Promise<Map<string, string>> {
	const ids = items.map((i) => Number(i.id));
	if (ids.length === 0) return new Map();
	const rows = await db.select().from(paidMark).where(inArray(paidMark.itemId, ids));
	return new Map(rows.map((m) => [occurrenceKey(String(m.itemId), m.originalDate), m.markedAt]));
}

type AnswerRow = typeof paymentConfirmation.$inferSelect;

/**
 * The latest answer on each payment among the owner's FINISHED check-ins, by `itemId|originalDate`:
 * ordered by when the check-in finished, then its id. The one place "latest" is decided, so the
 * readers of answers (`listOutstanding`, `listCarryAnswers`, `latestAnswers`) never disagree.
 */
export async function latestFinishedAnswers(
	db: Db,
	ownerId: number
): Promise<Map<string, { pc: AnswerRow; finishedAt: string }>> {
	const latest = new Map<string, { pc: AnswerRow; finishedAt: string }>();
	const answered = await db
		.select({ pc: paymentConfirmation, finishedAt: checkIn.finishedAt })
		.from(paymentConfirmation)
		.innerJoin(checkIn, eq(checkIn.id, paymentConfirmation.checkInId))
		.where(and(eq(checkIn.ownerId, ownerId), isNotNull(checkIn.finishedAt)))
		.orderBy(checkIn.finishedAt, checkIn.id);
	for (const { pc, finishedAt } of answered) {
		latest.set(occurrenceKey(String(pc.itemId), pc.originalDate), {
			pc,
			finishedAt: finishedAt ?? ''
		});
	}
	return latest;
}

/** The latest finished check-in's answer on each occurrence, by `itemId|originalDate`. */
async function latestAnswers(
	db: Db,
	ownerId: number
): Promise<Map<string, { at: string; paid: boolean; missed: boolean; carries: boolean }>> {
	const latest = new Map<
		string,
		{ at: string; paid: boolean; missed: boolean; carries: boolean }
	>();
	for (const [key, { pc, finishedAt }] of await latestFinishedAnswers(db, ownerId)) {
		latest.set(key, {
			at: finishedAt,
			// A part answer is stored as `missed` with `paid_minor` set: never counted as paid here.
			paid: pc.status === 'paid' && pc.paidMinor === null,
			missed: pc.status === 'missed',
			carries: pc.carries
		});
	}
	return latest;
}

/**
 * The occurrences that count as paid, by `itemId|originalDate`. The latest word on each wins: a
 * finished check-in's answer, paid or missed, or a mark made on the plan after that check-in.
 */
export async function paidOccurrences(
	db: Db,
	ownerId: number,
	items: readonly Item[]
): Promise<Set<string>> {
	const latest = await latestAnswers(db, ownerId);
	for (const [key, markedAt] of await listPaidMarks(db, items)) {
		const answer = latest.get(key);
		if (!answer || markedAt > answer.at) {
			latest.set(key, { at: markedAt, paid: true, missed: false, carries: false });
		}
	}
	return new Set([...latest].filter(([, v]) => v.paid).map(([key]) => key));
}

/**
 * The paid marks still standing, as the engine reads them: `paidOn` is the day the mark was made in
 * the owner's time zone (UTC until they have chosen one). A mark a later finished check-in answered,
 * paid or missed, is dropped: the check-in's word is the latest (the rule `paidOccurrences` uses, a
 * tie going to the answer). Nothing reads these in the number yet.
 */
export async function standingPaidMarks(
	db: Db,
	ownerId: number,
	items: readonly Item[],
	timeZone: string | null
): Promise<PaidMark[]> {
	const answers = await latestAnswers(db, ownerId);
	const marks: PaidMark[] = [];
	const ids = items.map((i) => Number(i.id));
	const rows =
		ids.length === 0 ? [] : await db.select().from(paidMark).where(inArray(paidMark.itemId, ids));
	for (const row of rows) {
		const key = occurrenceKey(String(row.itemId), row.originalDate);
		const answer = answers.get(key);
		if (answer && row.markedAt <= answer.at) continue;
		marks.push({
			itemId: String(row.itemId),
			originalDate: parseCalDate(row.originalDate),
			paidOn: todayIn(timeZone ?? 'UTC', new Date(row.markedAt)),
			markedAt: row.markedAt,
			...(row.fromElsewhere ? { elsewhere: true } : {})
		});
	}
	return marks.sort(
		(a, b) =>
			a.markedAt.localeCompare(b.markedAt) ||
			Number(a.itemId) - Number(b.itemId) ||
			a.originalDate.localeCompare(b.originalDate)
	);
}

// ---- Paid parts ----

export type PartResult = { ok: true; id: number } | { ok: false; message: string };

const NO_SUCH_PAYMENT = 'That payment could not be found. Go back and try again.';
const PART_NOT_EARLY = 'This payment is due today or has passed, so it cannot be paid early.';
const PART_WHOLE_MARK = 'This one is marked paid early. Tap Undo on the plan first.';
export const PART_STALE = 'This was already updated. Check the amount and try again.';

/** Why a skip or a move was refused while parts stand, in words ready to show. */
export const SKIP_REFUSED_PART =
	'Part of this one is marked paid early. Take that part off the plan first.';
export const MOVE_REFUSED_PART =
	'Part of this one is marked paid early, so its date cannot move. Take that part off the plan first.';

/** Every old "did not go out" answer still standing, by `itemId|originalDate`: the engine's `missed`. */
async function oldMissedKeys(db: Db, ownerId: number): Promise<Set<string>> {
	const answers = await latestAnswers(db, ownerId);
	return new Set([...answers].filter(([, a]) => a.missed && !a.carries).map(([key]) => key));
}

/**
 * How much is left to pay on one occurrence right now, worked out by the engine's walk from the
 * owner's parts, standing marks and carry answers: never by arithmetic here.
 */
async function leftNow(
	db: Db,
	ownerId: number,
	item: Item,
	overrides: readonly Override[],
	today: CalDate,
	timeZone: string | null,
	occurrence: Occurrence
): Promise<Minor> {
	const walk = ledger({
		items: [item],
		overrides,
		today,
		paidParts: await listPaidParts(db, ownerId, [item], timeZone),
		paidMarks: await standingPaidMarks(db, ownerId, [item], timeZone),
		carryAnswers: await listCarryAnswers(db, ownerId, [item]),
		missed: await oldMissedKeys(db, ownerId)
	});
	return leftOn(walk, occurrence);
}

/**
 * Pays part of one payment early (ADR-0034). `shownLeft` is what the page showed as left: if it is
 * no longer what is left, nothing is saved, so a double tap or a stale page cannot pay twice. Under
 * the owner lock, so the check and the write are one step.
 */
export async function addPaidPart(
	db: Db,
	ownerId: number,
	input: {
		itemId: number;
		originalDate: CalDate;
		amount: Minor;
		shownLeft: Minor;
		/** Paid from somewhere else than the account: nothing comes off the number for it. */
		fromElsewhere?: boolean;
	},
	now: Date
): Promise<PartResult> {
	const refuse = (message: string): PartResult => ({ ok: false, message });
	return db.transaction(async (tx) => {
		await lockOwner(tx, ownerId);
		const item = await getItem(tx, ownerId, input.itemId);
		if (!item || item.kind === 'income') return refuse(NO_SUCH_PAYMENT);
		const settings = await getOwner(tx, ownerId);
		const overrides = await listOverrides(tx, ownerId, [item]);
		// The occurrence is found where its change put it, as `earlyPayments` finds a marked one.
		const change = overrides.find((o) => o.originalDate === input.originalDate);
		const due = change?.action === 'change' && change.date ? change.date : input.originalDate;
		const occurrence = expand([item], overrides, due, due).find(
			(o) => o.originalDate === input.originalDate
		);
		if (!occurrence) return refuse(NO_SUCH_PAYMENT);
		if (ownerToday(settings, now) >= occurrence.date) return refuse(PART_NOT_EARLY);
		const marks = await standingPaidMarks(tx, ownerId, [item], settings.timeZone);
		if (marks.some((m) => m.originalDate === input.originalDate)) return refuse(PART_WHOLE_MARK);
		if (!Number.isSafeInteger(input.amount) || input.amount <= 0) {
			return refuse('Enter an amount above zero.');
		}
		const left = await leftNow(
			tx,
			ownerId,
			item,
			overrides,
			ownerToday(settings, now),
			settings.timeZone,
			occurrence
		);
		if (input.shownLeft !== left) return refuse(PART_STALE);
		if (left <= 0) return refuse('Nothing is left to pay on this one.');
		if (input.amount > left) {
			return refuse(`That is more than is left (${moneyText(left, settings.currency)}).`);
		}
		const [row] = await tx
			.insert(paidPart)
			.values({
				itemId: input.itemId,
				originalDate: input.originalDate,
				amountMinor: input.amount,
				markedAt: now.toISOString(),
				fromElsewhere: input.fromElsewhere === true
			})
			.returning({ id: paidPart.id });
		return { ok: true as const, id: row.id };
	});
}

export const PART_REMOVE_PAST =
	'This payment is due today or has passed, so this part can’t be taken off.';
export const PART_REMOVE_ANSWERED =
	'This payment was already answered at a payday update, so this part can’t be taken off.';

/**
 * Takes one part off, if it is the owner's own and can still be taken back honestly: the payment
 * is still ahead (owner's zone) and no finished payday update has answered it (that update's
 * `asked` was worked out after the part). Otherwise nothing changes and the reason is returned.
 */
export async function removePaidPart(
	db: Db,
	ownerId: number,
	partId: number,
	now: Date
): Promise<{ ok: true } | { ok: false; message: string }> {
	return db.transaction(async (tx) => {
		await lockOwner(tx, ownerId);
		const [part] = await tx.select().from(paidPart).where(eq(paidPart.id, partId));
		const item = part ? await getItem(tx, ownerId, part.itemId) : null;
		if (!part || !item) return { ok: false as const, message: NO_SUCH_PAYMENT };
		const settings = await getOwner(tx, ownerId);
		const overrides = await listOverrides(tx, ownerId, [item]);
		const originalDate = parseCalDate(part.originalDate);
		const change = overrides.find((o) => o.originalDate === originalDate);
		const due = change?.action === 'change' && change.date ? change.date : originalDate;
		const occurrence = expand([item], overrides, due, due).find(
			(o) => o.originalDate === originalDate
		);
		// A payment that no longer exists (its bill ended or its repeat changed) can still have its
		// part taken off, unless an update answered it: the person is saying it was not paid after all.
		if (occurrence && ownerToday(settings, now) >= occurrence.date) {
			return { ok: false as const, message: PART_REMOVE_PAST };
		}
		const answered = (await latestAnswers(tx, ownerId)).has(
			occurrenceKey(String(part.itemId), part.originalDate)
		);
		if (answered) return { ok: false as const, message: PART_REMOVE_ANSWERED };
		await tx.delete(paidPart).where(eq(paidPart.id, partId));
		return { ok: true as const };
	});
}

/**
 * The parts paid early, as the engine reads them: `paidOn` is the day each was made in the owner's
 * time zone (UTC until they have chosen one). Parts always stand: a later payday-update answer does
 * not drop them, because what it asked was worked out after them. In the order they were made.
 */
export async function listPaidParts(
	db: Db,
	_ownerId: number,
	items: readonly Item[],
	timeZone: string | null
): Promise<PaidPart[]> {
	const ids = items.map((i) => Number(i.id));
	if (ids.length === 0) return [];
	const rows = await db
		.select()
		.from(paidPart)
		.where(inArray(paidPart.itemId, ids))
		.orderBy(asc(paidPart.markedAt), asc(paidPart.id));
	return rows.map((p) => ({
		id: String(p.id),
		itemId: String(p.itemId),
		originalDate: parseCalDate(p.originalDate),
		amount: minor(p.amountMinor),
		paidOn: todayIn(timeZone ?? 'UTC', new Date(p.markedAt)),
		markedAt: p.markedAt,
		...(p.fromElsewhere ? { elsewhere: true } : {})
	}));
}

/** The carry payments of finished check-ins: what updates paid on an unpaid line (ADR-0034). */
export async function listCarryPayments(db: Db, ownerId: number) {
	return db
		.select({
			itemId: carryPayment.itemId,
			sourceDate: carryPayment.sourceDate,
			amountMinor: carryPayment.amountMinor,
			/** The day of the update that paid it: the money had left the account by then. */
			on: checkIn.asOf
		})
		.from(carryPayment)
		.innerJoin(checkIn, eq(checkIn.id, carryPayment.checkInId))
		.where(and(eq(checkIn.ownerId, ownerId), isNotNull(checkIn.finishedAt)));
}

/**
 * The payday-update answers given from Phase 14 on, as the engine reads them. Only finished
 * check-ins count, and the latest answer for a payment wins (the order `latestAnswers` uses): when
 * that latest answer is an old one (`carries` false), the payment has no carry answer. `asked` is
 * what the update showed as left; `paid` is all of it for "paid", the part for a part answer and 0 for
 * "not paid". A part answer is stored as status `missed` with `paid_minor` set, so an older version of
 * the code reading it sees "did not go out" and errs low. `paidLater` is what later updates paid on the
 * unpaid line the answer left (`carry_payment`, never a rewrite of the answer).
 */
export async function listCarryAnswers(
	db: Db,
	ownerId: number,
	items: readonly Item[]
): Promise<CarryAnswer[]> {
	const known = new Set(items.map((i) => Number(i.id)));
	if (known.size === 0) return [];
	// Every finished answer, oldest first: `answeredAt` is when a payment FIRST carried an unpaid
	// amount. A held line is never re-answered (it is settled in `carry_payment`); the way a payment
	// is answered twice is a move: an answered payment moved into a later update's window is asked
	// again. Its carry still dates from the first answer that left something unpaid, so a part or mark
	// made after that moment pays the carry first. An answer that leaves nothing unpaid ends the
	// carry, so a later "not paid" starts a new one dated from itself.
	const answered = await db
		.select({ pc: paymentConfirmation, finishedAt: checkIn.finishedAt })
		.from(paymentConfirmation)
		.innerJoin(checkIn, eq(checkIn.id, paymentConfirmation.checkInId))
		.where(and(eq(checkIn.ownerId, ownerId), isNotNull(checkIn.finishedAt)))
		.orderBy(checkIn.finishedAt, checkIn.id);
	const latest = new Map<string, { pc: AnswerRow; at: string }>();
	const firstUnpaid = new Map<string, string>();
	for (const { pc, finishedAt } of answered) {
		const key = occurrenceKey(String(pc.itemId), pc.originalDate);
		const at = finishedAt ?? '';
		latest.set(key, { pc, at });
		if (!pc.carries) {
			firstUnpaid.delete(key);
			continue;
		}
		const paid =
			pc.status === 'paid' ? pc.amountMinor : Math.min(pc.paidMinor ?? 0, pc.amountMinor);
		if (paid >= pc.amountMinor) firstUnpaid.delete(key);
		else if (!firstUnpaid.has(key)) firstUnpaid.set(key, at);
	}
	// What later updates paid on an unpaid line, by the payment its carry came out of.
	const paidLater = new Map<string, number>();
	const paidLaterOn = new Map<string, { on: CalDate; amount: Minor }[]>();
	for (const row of await listCarryPayments(db, ownerId)) {
		const key = occurrenceKey(String(row.itemId), row.sourceDate);
		paidLater.set(key, (paidLater.get(key) ?? 0) + row.amountMinor);
		if (row.amountMinor === 0) continue;
		const days = paidLaterOn.get(key) ?? [];
		days.push({ on: parseCalDate(row.on), amount: minor(row.amountMinor) });
		paidLaterOn.set(key, days);
	}
	const out: CarryAnswer[] = [];
	for (const [key, { pc, at }] of latest) {
		if (!pc.carries || !known.has(pc.itemId)) continue;
		const paid =
			pc.status === 'paid' ? pc.amountMinor : Math.min(pc.paidMinor ?? 0, pc.amountMinor);
		out.push({
			itemId: String(pc.itemId),
			originalDate: parseCalDate(pc.originalDate),
			asked: minor(pc.amountMinor),
			paid: minor(paid),
			answeredAt: firstUnpaid.get(key) ?? at,
			...((paidLater.get(key) ?? 0) > 0
				? { paidLater: minor(paidLater.get(key)!), paidLaterOn: paidLaterOn.get(key) ?? [] }
				: {})
		});
	}
	return out.sort(
		(a, b) =>
			a.answeredAt.localeCompare(b.answeredAt) ||
			Number(a.itemId) - Number(b.itemId) ||
			a.originalDate.localeCompare(b.originalDate)
	);
}

// ---- Overrides ----

export async function listOverrides(
	db: Db,
	ownerId: number,
	items?: readonly Item[]
): Promise<Override[]> {
	const ids = (items ?? (await listItems(db, ownerId))).map((i) => Number(i.id));
	if (ids.length === 0) return [];
	const rows = await db
		.select()
		.from(occurrenceOverride)
		.where(inArray(occurrenceOverride.itemId, ids));
	return rows.map(rowToOverride);
}

/** Why a skip was refused, in words ready to show. */
export const SKIP_REFUSED_EARLY = 'This one is marked paid early. Tap Undo on the plan first.';

/** Why a date change or an Undo was refused while a whole early mark stands, in words ready to show. */
export const MOVE_REFUSED_EARLY =
	'This payment is marked paid early. Take that mark off first, then change its date.';

/**
 * Whether a standing whole early mark would stop counting if the payment's due date went from
 * `currentDue` to `newDue`. A mark counts as early only when it was made before the due date; a mark
 * made on or after the current due date is already a label and blocks nothing. A move to a date on or
 * before the day the mark was made turns it into a label, and the paid bill then counts nowhere.
 */
async function moveWouldDropMark(
	tx: Db,
	ownerId: number,
	item: Item,
	originalDate: CalDate,
	currentDue: CalDate,
	newDue: CalDate
): Promise<boolean> {
	const settings = await getOwner(tx, ownerId);
	const marks = await standingPaidMarks(tx, ownerId, [item], settings.timeZone);
	return marks.some(
		(m) => m.originalDate === originalDate && m.paidOn < currentDue && newDue <= m.paidOn
	);
}

/**
 * Skips or changes one occurrence; doing it again for the same occurrence replaces the first. A skip
 * is refused (`ok: false`, `message` ready to show) while the occurrence has a standing paid-early
 * mark: the money has left the account, and a skip would make the engine ignore the mark and put it
 * back in the number (ADR-0009: too high). The owner takes the mark off first. A change is allowed.
 * The same holds for a skip, or a change of date, while parts stand on the occurrence (ADR-0034).
 * A change of date is also refused when it would put the due date on or before the day a whole early
 * mark was made (TSK-cbf998): the mark would turn into a label and the paid bill count nowhere.
 */
export async function setOverride(
	db: Db,
	ownerId: number,
	itemId: number,
	input: OverrideInput
): Promise<{ ok: true } | { ok: false; message: string }> {
	const row = overrideToRow(itemId, input);
	// The check and the write are one step under the owner lock, so a "Paid early" made at the same
	// moment cannot slip in between them.
	return db.transaction(async (tx) => {
		await lockOwner(tx, ownerId);
		const item = await getItem(tx, ownerId, itemId);
		if (!item) throw new Error(`No item ${itemId}`);
		if (input.action === 'skip') {
			const settings = await getOwner(tx, ownerId);
			const marks = await standingPaidMarks(tx, ownerId, [item], settings.timeZone);
			const overrides = await listOverrides(tx, ownerId, [item]);
			const early = earlyPayments([item], overrides, marks);
			if (early.some((e) => e.occurrence.originalDate === input.originalDate)) {
				return { ok: false as const, message: SKIP_REFUSED_EARLY };
			}
		}
		if (input.action === 'change') {
			const held = (await listOverrides(tx, ownerId, [item])).find(
				(o) => o.originalDate === input.originalDate
			);
			const currentDue = held?.action === 'change' && held.date ? held.date : input.originalDate;
			const newDue = input.date ?? input.originalDate;
			if (
				newDue !== currentDue &&
				(await moveWouldDropMark(tx, ownerId, item, input.originalDate, currentDue, newDue))
			) {
				return { ok: false as const, message: MOVE_REFUSED_EARLY };
			}
		}
		// Parts stand on the payment as the whole mark does, so the payment may neither vanish nor
		// move out from under them (the parts count only before the due date).
		const [part] = await tx
			.select({ id: paidPart.id })
			.from(paidPart)
			.where(and(eq(paidPart.itemId, itemId), eq(paidPart.originalDate, input.originalDate)))
			.limit(1);
		if (part) {
			if (input.action === 'skip') return { ok: false as const, message: SKIP_REFUSED_PART };
			// The save writes `input.date`, or none (the rule's date) when it is left out, so a change
			// with no date moves a moved payment back: always compare where it would end up.
			const held = (await listOverrides(tx, ownerId, [item])).find(
				(o) => o.originalDate === input.originalDate
			);
			const currentDue = held?.action === 'change' && held.date ? held.date : input.originalDate;
			if ((input.date ?? input.originalDate) !== currentDue) {
				return { ok: false as const, message: MOVE_REFUSED_PART };
			}
		}
		await tx
			.insert(occurrenceOverride)
			.values(row)
			.onConflictDoUpdate({
				target: [occurrenceOverride.itemId, occurrenceOverride.originalDate],
				set: { action: row.action, newDate: row.newDate, newAmountMinor: row.newAmountMinor }
			});
		return { ok: true as const };
	});
}

/**
 * Undo: the occurrence goes back to what its rule says. Refused (`ok: false`, `message` ready to
 * show) when that would move a payment that has parts on it back to its rule date. The check and the
 * delete are one step under the owner lock. `removed` is false when there was nothing to undo.
 */
export async function removeOverride(
	db: Db,
	ownerId: number,
	itemId: number,
	originalDate: CalDate
): Promise<{ ok: true; removed: boolean } | { ok: false; message: string }> {
	return db.transaction(async (tx) => {
		await lockOwner(tx, ownerId);
		const item = await getItem(tx, ownerId, itemId);
		if (!item) return { ok: true as const, removed: false };
		const held = (await listOverrides(tx, ownerId, [item])).find(
			(o) => o.originalDate === originalDate
		);
		if (held?.action === 'change' && held.date && held.date !== originalDate) {
			if (await moveWouldDropMark(tx, ownerId, item, originalDate, held.date, originalDate)) {
				return { ok: false as const, message: MOVE_REFUSED_EARLY };
			}
			const [part] = await tx
				.select({ id: paidPart.id })
				.from(paidPart)
				.where(and(eq(paidPart.itemId, itemId), eq(paidPart.originalDate, originalDate)))
				.limit(1);
			if (part) return { ok: false as const, message: MOVE_REFUSED_PART };
		}
		const removed = await tx
			.delete(occurrenceOverride)
			.where(
				and(
					eq(occurrenceOverride.itemId, itemId),
					eq(occurrenceOverride.originalDate, originalDate)
				)
			)
			.returning({ id: occurrenceOverride.id });
		return { ok: true as const, removed: removed.length > 0 };
	});
}

// ---- Everything the number needs ----

export type Plan = {
	settings: OwnerSettings;
	today: CalDate;
	balance: Balance;
	items: Item[];
	overrides: Override[];
	/** Logged spending that still counts (ADR-0012); empty until there is a balance. */
	expenses: ExpenseRow[];
	/** The sum of `expenses`, in minor units. */
	expensesTotal: Minor;
	/** Goal deposits that still count (ADR-0032): money moved to savings since the balance. */
	goalDeposits: Minor;
};

/** The data layer for the home screen: one read of everything `safeToSpend` takes. */
export async function loadPlan(db: Db, ownerId: number, now: Date): Promise<Plan> {
	const settings = await getOwner(db, ownerId);
	const items = await listItems(db, ownerId);
	const counting = await countingExpenses(db, ownerId);
	const deposits = await countingDeposits(db, ownerId);
	return {
		settings,
		today: ownerToday(settings, now),
		balance: await getBalance(db, ownerId),
		items,
		overrides: await listOverrides(db, ownerId, items),
		expenses: counting.expenses,
		expensesTotal: counting.total,
		goalDeposits: deposits.total
	};
}
