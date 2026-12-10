/**
 * A savings goal's progress (ADR-0032): what is left to save, how far along it is for the ring, and,
 * when it has a date, how much each paycheck has to put in to reach it on time. Pure: no framework,
 * no database. What it has saved is its deposits less its withdrawals, worked out by the server.
 */
import { addDays, compareDates, type CalDate } from './dates.ts';
import { minor, sub, type Minor } from './money.ts';
import { paydays } from './periods.ts';
import type { Item, Override } from './schedule.ts';

export type GoalProgress = {
	/** How much more is needed; 0 once the target is met or passed. */
	left: Minor;
	/** Saved over target, as a whole percent from 0 to 100, rounded down: 100 only when it is met. */
	percent: number;
	/**
	 * With a date still ahead and something left: the paychecks that can put money in before it (this
	 * one, and every payday after today up to and including the date), and the amount each one needs,
	 * rounded up to the cent so they add up to at least what is left. Null otherwise.
	 */
	perPaycheck: { amount: Minor; paychecks: number } | null;
};

export function goalProgress(input: {
	target: Minor;
	saved: Minor;
	targetOn: CalDate | null;
	today: CalDate;
	items: readonly Item[];
	overrides: readonly Override[];
}): GoalProgress {
	const { target, saved, targetOn, today } = input;
	const left = minor(Math.max(0, sub(target, saved)));
	const percent =
		saved <= 0 ? 0 : saved >= target ? 100 : Math.min(99, Math.floor((saved * 100) / target));
	if (left === 0 || targetOn === null || compareDates(targetOn, today) < 0) {
		return { left, percent, perPaycheck: null };
	}
	const after =
		compareDates(targetOn, today) > 0
			? paydays(input.items, input.overrides, addDays(today, 1), targetOn).length
			: 0;
	const paychecks = 1 + after;
	return { left, percent, perPaycheck: { amount: minor(Math.ceil(left / paychecks)), paychecks } };
}
