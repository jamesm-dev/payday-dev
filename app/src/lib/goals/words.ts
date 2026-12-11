/** The words a goal is shown in (ADR-0032). Plain text for a person who has never kept a budget. */

/** "42% saved", the ring's name for a screen reader and its caption. */
export const savedLabel = (percent: number): string => `${percent}% saved`;

/**
 * What to put in on each payday to reach the date, or null when there is no date or nothing left.
 * `amount` is already money text; `date` is the goal's day in words.
 */
export function perPaydayText(
	perPaycheck: { amount: string; paychecks: number } | null,
	date: string | null
): string | null {
	if (!perPaycheck || !date) return null;
	if (perPaycheck.paychecks === 1) {
		return `Put in ${perPaycheck.amount} on your next payday to reach it by ${date}.`;
	}
	return `Put in ${perPaycheck.amount} each payday to reach it by ${date}. That is ${perPaycheck.paychecks} paydays.`;
}
