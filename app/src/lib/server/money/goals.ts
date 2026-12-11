/**
 * Savings goals (ADR-0032): a name, a target and an optional date, and the money put in and taken
 * out. What a goal has saved is its deposits less its withdrawals. Every function is scoped to one
 * owner, and an id that is not theirs finds nothing.
 *
 * A deposit is money moved out of the account to savings: it lowers the safe-to-spend number at once
 * and counts until a newer balance (goalDeposits.ts). One bigger than the number, or any while the
 * number is zero or below, is refused and saves nothing. The number is worked out again inside the
 * owner lock before the deposit is written, so two deposits at once cannot both pass. A withdrawal
 * never touches the number: the money is back in the account, and the next balance shows it.
 * Deposits need a connection, like everything but expenses (ADR-0024).
 */
import { and, asc, count, desc, eq, sql } from 'drizzle-orm';
import { checkAmount, checkDate, text, type Checked, type Problems } from '#lib/checks.ts';
import { compareDates, parseCalDate, type CalDate } from '#lib/domain/dates.ts';
import { minor, type Minor } from '#lib/domain/money.ts';
import { moneyText } from '#lib/format.ts';
import { lockOwner } from '#lib/server/db/lock.ts';
import type { Db } from '#lib/server/db/open.ts';
import { goal, goalEntry } from '#lib/server/db/schema.ts';
import { computeSafe } from './home.ts';
import { getOwner, ownerToday } from './store.ts';

export const MAX_GOAL_NAME = 60;
/** 100,000,000.00: far beyond what anyone saves toward here, well inside what integers hold. */
export const MAX_GOAL_MINOR = 10_000_000_000;
/** The most goals one person keeps. */
export const MAX_GOALS = 30;

export type GoalInput = { name: string; target: Minor; targetOn: CalDate | null };

/**
 * The goal form: `name`, `target` (an amount) and an optional `date` to reach it by, which must be
 * after today. Every message is written for someone who has never kept a budget.
 */
export function checkGoal(form: Record<string, unknown>, today: CalDate): Checked<GoalInput> {
	const problems: Problems = {};
	const name = text(form.name).replace(/\s+/g, ' ');
	if (!name) problems.name = 'Give the goal a name, like New phone.';
	else if (name.length > MAX_GOAL_NAME) problems.name = `Use ${MAX_GOAL_NAME} letters or fewer.`;

	const target = checkAmount(form.target);
	if (!target.ok) problems.target = target.problems.amount;
	else if (target.value > MAX_GOAL_MINOR) problems.target = 'That amount is too big.';

	let targetOn: CalDate | null = null;
	if (text(form.date)) {
		const date = checkDate(form.date, 'the day you want to reach it');
		if (!date.ok) problems.date = date.problems.date;
		else if (compareDates(date.value, today) <= 0) {
			problems.date = 'Choose a day after today, or leave it empty.';
		} else targetOn = date.value;
	}

	if (Object.keys(problems).length > 0 || !target.ok) return { ok: false, problems };
	return { ok: true, value: { name, target: target.value, targetOn } };
}

export type GoalRow = {
	id: number;
	name: string;
	target: Minor;
	targetOn: CalDate | null;
	/** When it was marked reached, ISO; null while saving. */
	reachedAt: string | null;
	/** Deposits less withdrawals. */
	saved: Minor;
};

export type GoalEntryRow = {
	id: number;
	kind: 'deposit' | 'withdrawal';
	amount: Minor;
	onDay: CalDate;
	loggedAt: string;
};

/** Deposits less withdrawals, per goal, for one owner. */
async function savedByGoal(db: Db, ownerId: number): Promise<Map<number, Minor>> {
	const rows = await db
		.select({
			goalId: goalEntry.goalId,
			saved: sql<string>`sum(case when ${goalEntry.kind} = 'deposit' then ${goalEntry.amountMinor} else -${goalEntry.amountMinor} end)`
		})
		.from(goalEntry)
		.where(eq(goalEntry.ownerId, ownerId))
		.groupBy(goalEntry.goalId);
	return new Map(rows.map((r) => [r.goalId, minor(Number(r.saved))]));
}

function toGoal(row: typeof goal.$inferSelect, saved: Map<number, Minor>): GoalRow {
	return {
		id: row.id,
		name: row.name,
		target: minor(row.targetMinor),
		targetOn: row.targetOn === null ? null : parseCalDate(row.targetOn),
		reachedAt: row.reachedAt,
		saved: saved.get(row.id) ?? minor(0)
	};
}

/** The person's goals: those still being saved for first, then the reached ones, oldest first. */
export async function listGoals(db: Db, ownerId: number): Promise<GoalRow[]> {
	const rows = await db
		.select()
		.from(goal)
		.where(eq(goal.ownerId, ownerId))
		.orderBy(sql`${goal.reachedAt} is not null`, asc(goal.id));
	const saved = await savedByGoal(db, ownerId);
	return rows.map((r) => toGoal(r, saved));
}

export async function getGoal(db: Db, ownerId: number, id: number): Promise<GoalRow | null> {
	const [row] = await db
		.select()
		.from(goal)
		.where(and(eq(goal.id, id), eq(goal.ownerId, ownerId)));
	if (!row) return null;
	return toGoal(row, await savedByGoal(db, ownerId));
}

/** A goal's entries, newest first. */
export async function listGoalEntries(
	db: Db,
	ownerId: number,
	goalId: number
): Promise<GoalEntryRow[]> {
	const rows = await db
		.select()
		.from(goalEntry)
		.where(and(eq(goalEntry.goalId, goalId), eq(goalEntry.ownerId, ownerId)))
		.orderBy(desc(goalEntry.onDay), desc(goalEntry.id));
	return rows.map((r) => ({
		id: r.id,
		kind: r.kind === 'withdrawal' ? 'withdrawal' : 'deposit',
		amount: minor(r.amountMinor),
		onDay: parseCalDate(r.onDay),
		loggedAt: r.loggedAt
	}));
}

export type Refused = { ok: false; problem: string };

export async function addGoal(
	db: Db,
	ownerId: number,
	input: GoalInput,
	now: Date
): Promise<{ ok: true; id: number } | Refused> {
	return db.transaction(async (tx) => {
		await lockOwner(tx, ownerId);
		const [{ n }] = await tx.select({ n: count() }).from(goal).where(eq(goal.ownerId, ownerId));
		if (Number(n) >= MAX_GOALS) {
			return {
				ok: false as const,
				problem: `You have ${MAX_GOALS} goals, the most Payday keeps. Remove one you are done with first.`
			};
		}
		const at = now.toISOString();
		const [row] = await tx
			.insert(goal)
			.values({
				ownerId,
				name: input.name,
				targetMinor: input.target,
				targetOn: input.targetOn,
				createdAt: at,
				updatedAt: at
			})
			.returning({ id: goal.id });
		return { ok: true as const, id: row!.id };
	});
}

/** A new name, target or date. What it has saved stays. False when the goal is not the person's. */
export async function updateGoal(
	db: Db,
	ownerId: number,
	id: number,
	input: GoalInput,
	now: Date
): Promise<boolean> {
	const changed = await db
		.update(goal)
		.set({
			name: input.name,
			targetMinor: input.target,
			targetOn: input.targetOn,
			updatedAt: now.toISOString()
		})
		.where(and(eq(goal.id, id), eq(goal.ownerId, ownerId)))
		.returning({ id: goal.id });
	return changed.length > 0;
}

/** Marks it reached, or back to saving. False when the goal is not the person's. */
export async function setGoalReached(
	db: Db,
	ownerId: number,
	id: number,
	reached: boolean,
	now: Date
): Promise<boolean> {
	const at = now.toISOString();
	const changed = await db
		.update(goal)
		.set({ reachedAt: reached ? at : null, updatedAt: at })
		.where(and(eq(goal.id, id), eq(goal.ownerId, ownerId)))
		.returning({ id: goal.id });
	return changed.length > 0;
}

/**
 * Removes a goal and its entries. Its deposits that still counted stop counting, so their amount goes
 * back to the number. Under the owner lock, as a deposit is. False when the goal is not the person's.
 */
export async function removeGoal(db: Db, ownerId: number, id: number): Promise<boolean> {
	return db.transaction(async (tx) => {
		await lockOwner(tx, ownerId);
		const removed = await tx
			.delete(goal)
			.where(and(eq(goal.id, id), eq(goal.ownerId, ownerId)))
			.returning({ id: goal.id });
		return removed.length > 0;
	});
}

export type EntryResult = { ok: true } | Refused | { ok: false; notFound: true };

const NOT_FOUND = { ok: false as const, notFound: true as const };

/**
 * Puts money into a goal, if the number allows it. Inside the owner lock: the number is worked out
 * again from what is saved now, deposits made a moment ago included, and the deposit is refused when
 * it is bigger than the number or the number is zero or below. Refused, nothing is saved.
 */
export async function depositToGoal(
	db: Db,
	ownerId: number,
	goalId: number,
	rawAmount: unknown,
	now: Date
): Promise<EntryResult> {
	const amount = checkAmount(rawAmount);
	return db.transaction(async (tx) => {
		await lockOwner(tx, ownerId);
		const found = await getGoal(tx, ownerId, goalId);
		if (!found) return NOT_FOUND;
		if (!amount.ok) return { ok: false as const, problem: amount.problems.amount };
		if (found.reachedAt !== null) {
			return {
				ok: false as const,
				problem: 'This goal is marked reached. Mark it as still saving to put more in.'
			};
		}
		const computed = await computeSafe(tx, ownerId, now);
		if (computed.state !== 'ready') {
			return {
				ok: false as const,
				problem: 'Payday needs your balance and your next payday before money can go into a goal.'
			};
		}
		const money = (n: number) => moneyText(n, computed.plan.settings.currency);
		const number = computed.result.amount;
		if (number <= 0) {
			return {
				ok: false as const,
				problem: `Your safe-to-spend number is ${money(number)}. Money can go into a goal only while it is above zero.`
			};
		}
		if (amount.value > number) {
			return {
				ok: false as const,
				problem: `That is more than your safe-to-spend number, ${money(number)}. Put in ${money(number)} or less.`
			};
		}
		await tx.insert(goalEntry).values({
			ownerId,
			goalId,
			kind: 'deposit',
			amountMinor: amount.value,
			onDay: computed.plan.today,
			loggedAt: now.toISOString()
		});
		return { ok: true as const };
	});
}

/** Takes money back out of a goal: never more than it has saved. The number is left alone. */
export async function withdrawFromGoal(
	db: Db,
	ownerId: number,
	goalId: number,
	rawAmount: unknown,
	now: Date
): Promise<EntryResult> {
	const amount = checkAmount(rawAmount);
	return db.transaction(async (tx) => {
		await lockOwner(tx, ownerId);
		const found = await getGoal(tx, ownerId, goalId);
		if (!found) return NOT_FOUND;
		if (!amount.ok) return { ok: false as const, problem: amount.problems.amount };
		const settings = await getOwner(tx, ownerId);
		const money = (n: number) => moneyText(n, settings.currency);
		if (found.saved <= 0) {
			return { ok: false as const, problem: 'Nothing is saved in this goal yet.' };
		}
		if (amount.value > found.saved) {
			return {
				ok: false as const,
				problem: `This goal has ${money(found.saved)} saved. Take out ${money(found.saved)} or less.`
			};
		}
		await tx.insert(goalEntry).values({
			ownerId,
			goalId,
			kind: 'withdrawal',
			amountMinor: amount.value,
			onDay: ownerToday(settings, now),
			loggedAt: now.toISOString()
		});
		return { ok: true as const };
	});
}

/**
 * Removes one entry, made by mistake. A deposit that still counted gives its amount back to the
 * number. Refused when removing a deposit would leave the goal below nothing saved: money was taken
 * out after it, and that comes off first.
 */
export async function removeGoalEntry(
	db: Db,
	ownerId: number,
	goalId: number,
	entryId: number
): Promise<EntryResult> {
	return db.transaction(async (tx) => {
		await lockOwner(tx, ownerId);
		const found = await getGoal(tx, ownerId, goalId);
		if (!found) return NOT_FOUND;
		const [entry] = await tx
			.select()
			.from(goalEntry)
			.where(
				and(eq(goalEntry.id, entryId), eq(goalEntry.goalId, goalId), eq(goalEntry.ownerId, ownerId))
			);
		if (!entry) return NOT_FOUND;
		if (entry.kind === 'deposit' && found.saved - entry.amountMinor < 0) {
			return {
				ok: false as const,
				problem: 'Money was taken out of this goal after this went in. Remove that first.'
			};
		}
		await tx.delete(goalEntry).where(eq(goalEntry.id, entryId));
		return { ok: true as const };
	});
}
