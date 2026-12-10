/**
 * Which goal deposits still lower the safe-to-spend number (ADR-0032). A deposit is money moved out
 * of the account to savings, so it follows the rule a logged expense follows (ADR-0012): it counts
 * when its day is after the balance's day, or on that day and recorded after the balance was read.
 * Once a newer balance is read, the account no longer holds that money and the deposit is history.
 *
 * Kept apart from goals.ts, which needs the whole number to refuse a deposit: the data layer
 * (`loadPlan`) reads this, and the number is built from the data layer.
 */
import { and, eq, gte } from 'drizzle-orm';
import { minor, sum, type Minor } from '#lib/domain/money.ts';
import type { Db } from '#lib/server/db/open.ts';
import { account, goalEntry } from '#lib/server/db/schema.ts';
import { counts, type BalanceStamp } from './expenses.ts';
import { parseCalDate } from '#lib/domain/dates.ts';

/** The owner's current balance as the counting rule sees it; null without one. */
export async function balanceStamp(db: Db, ownerId: number): Promise<BalanceStamp | null> {
	const [acct] = await db.select().from(account).where(eq(account.ownerId, ownerId));
	if (!acct || acct.balanceMinor === null || acct.balanceAsOf === null) return null;
	return { asOf: parseCalDate(acct.balanceAsOf), savedAt: acct.balanceSavedAt };
}

/** Whether a deposit made on `onDay` and recorded at `loggedAt` counts against this balance. */
export const depositCounts = (
	e: { onDay: string; loggedAt: string },
	stamp: BalanceStamp | null
): boolean =>
	stamp !== null && counts({ spentOn: parseCalDate(e.onDay), loggedAt: e.loggedAt }, stamp);

/**
 * The deposits that count against the owner's current balance, and their total. Without a balance
 * nothing counts: the number is not shown, so there is nothing to lower.
 */
export async function countingDeposits(
	db: Db,
	ownerId: number
): Promise<{ ids: number[]; total: Minor }> {
	const stamp = await balanceStamp(db, ownerId);
	if (!stamp) return { ids: [], total: minor(0) };
	const rows = await db
		.select({
			id: goalEntry.id,
			amountMinor: goalEntry.amountMinor,
			onDay: goalEntry.onDay,
			loggedAt: goalEntry.loggedAt
		})
		.from(goalEntry)
		.where(
			and(
				eq(goalEntry.ownerId, ownerId),
				eq(goalEntry.kind, 'deposit'),
				gte(goalEntry.onDay, stamp.asOf)
			)
		);
	const counting = rows.filter((r) => depositCounts(r, stamp));
	return { ids: counting.map((r) => r.id), total: sum(counting.map((r) => minor(r.amountMinor))) };
}
