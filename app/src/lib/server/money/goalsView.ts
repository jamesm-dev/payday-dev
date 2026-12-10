/**
 * The Goals screens' words (ADR-0032): each goal as the page shows it, with its progress, the money
 * in text, and what to put in each payday. Reads only; the writes are in goals.ts.
 */
import { goalProgress } from '#lib/domain/goals.ts';
import { formatMinor, type Minor } from '#lib/domain/money.ts';
import { dateText, moneyText } from '#lib/format.ts';
import { perPaydayText } from '#lib/goals/words.ts';
import type { Db } from '#lib/server/db/open.ts';
import { computeSafe } from './home.ts';
import type { GoalEntryRow, GoalRow } from './goals.ts';
import type { Plan } from './store.ts';

export type GoalView = {
	id: string;
	name: string;
	reached: boolean;
	percent: number;
	saved: string;
	target: string;
	left: string;
	/** The day to reach it by, in words; null without one. */
	by: string | null;
	/** "Put in $50.00 each payday to reach it by …"; null without a date, or once there is nothing left. */
	perPayday: string | null;
};

export function presentGoal(row: GoalRow, plan: Plan): GoalView {
	const currency = plan.settings.currency;
	const money = (n: number) => moneyText(n, currency);
	const progress = goalProgress({
		target: row.target,
		saved: row.saved,
		targetOn: row.targetOn,
		today: plan.today,
		items: plan.items,
		overrides: plan.overrides
	});
	const by = row.targetOn === null ? null : dateText(row.targetOn);
	return {
		id: String(row.id),
		name: row.name,
		reached: row.reachedAt !== null,
		percent: progress.percent,
		saved: money(row.saved),
		target: money(row.target),
		left: money(progress.left),
		by,
		perPayday: row.reachedAt
			? null
			: perPaydayText(
					progress.perPaycheck && {
						amount: money(progress.perPaycheck.amount),
						paychecks: progress.perPaycheck.paychecks
					},
					by
				)
	};
}

export type EntryView = {
	id: string;
	deposit: boolean;
	amount: string;
	day: string;
};

export function presentEntries(rows: GoalEntryRow[], currency: string | null): EntryView[] {
	return rows.map((r) => ({
		id: String(r.id),
		deposit: r.kind === 'deposit',
		amount: moneyText(r.amount, currency),
		day: dateText(r.onDay)
	}));
}

/** An amount as a form shows it to be edited: "1,200.50". */
export const amountField = (n: Minor): string => formatMinor(n);

/**
 * What the safe-to-spend number allows into a goal now, in words: how much, or why nothing can go in.
 * Worked out the way depositToGoal does (the same computeSafe), so the words match what it will do.
 */
export async function allowance(
	db: Db,
	ownerId: number,
	now: Date
): Promise<{ text: string; open: boolean }> {
	const computed = await computeSafe(db, ownerId, now);
	if (computed.state !== 'ready') {
		return {
			text: 'Payday needs your balance and your next payday before money can go into a goal.',
			open: false
		};
	}
	const number = computed.result.amount;
	const text = moneyText(number, computed.plan.settings.currency);
	if (number <= 0) {
		return {
			text: `Your safe-to-spend number is ${text}, so nothing can go in right now.`,
			open: false
		};
	}
	return { text: `Your safe-to-spend number is ${text}. You can put in up to that.`, open: true };
}
