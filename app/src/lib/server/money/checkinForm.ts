/**
 * What the check-in forms may send, checked before anything reaches the database. Messages are
 * written for someone who has never kept a budget. Pure: no database, no framework.
 */
import { parseCalDate } from '#lib/domain/dates.ts';
import { formatMinor, type Minor } from '#lib/domain/money.ts';
import { checkAmount, checkBalance, type Checked, type Problems } from './validate.ts';

export type PayAnswer = { landed: true; amount: Minor } | { landed: false; amount: null };

/** "Did your pay land?" Yes needs the amount that arrived; no needs nothing more. */
export function checkPayAnswer(form: Record<string, unknown>): Checked<PayAnswer> {
	const landed = typeof form.landed === 'string' ? form.landed : '';
	if (landed === 'no') return { ok: true, value: { landed: false, amount: null } };
	if (landed !== 'yes') return { ok: false, problems: { landed: 'Choose yes or no.' } };
	const amount = checkAmount(form.amount);
	if (!amount.ok) {
		return {
			ok: false,
			problems: { amount: amount.problems.amount.replace('Enter an amount', 'Enter the pay') }
		};
	}
	return { ok: true, value: { landed: true, amount: amount.value } };
}

/** The balance the bank app shows right now. It may be zero or overdrawn. */
export function checkCurrentBalance(form: Record<string, unknown>): Checked<Minor> {
	const balance = checkBalance(form.balance);
	if (!balance.ok) return { ok: false, problems: { balance: balance.problems.amount } };
	return balance;
}

export type PaymentStatus = 'paid' | 'missed';

/** One payment's answer: paid, not paid, or paid part with an amount (ADR-0034). */
export type PaymentChoice = PaymentStatus | { part: Minor };

/** The form field that carries one payment's answer. */
export const statusField = (key: string) => `status:${key}`;

/** The form field that carries the amount of a "paid part" answer. */
export const partField = (key: string) => `part:${key}`;

/** `itemId|originalDate`, the key of one occurrence. */
export function occurrenceKey(itemId: string, originalDate: string): string {
	return `${itemId}|${originalDate}`;
}

/**
 * The key of an unpaid amount asked on its own line. It names the payment whose answer carried the
 * amount on, so a person's answer to the line re-answers that payment.
 */
export function carryLineKey(source: { itemId: string; originalDate: string }): string {
	return `carry:${occurrenceKey(source.itemId, source.originalDate)}`;
}

export function parseOccurrenceKey(key: string): { itemId: string; originalDate: string } | null {
	const [itemId, originalDate, extra] = key.split('|');
	if (!itemId || !originalDate || extra !== undefined) return null;
	try {
		parseCalDate(originalDate);
	} catch {
		return null;
	}
	return { itemId, originalDate };
}

/**
 * Every payment listed must be answered: paid, not paid, or paid part. A part is a whole amount above
 * zero and below what was asked (`limits`, by key): the whole amount is "paid", more is refused, and
 * what was typed comes back in the form. Answers for payments that were not listed are ignored, so a
 * forged form cannot add one.
 */
export function checkPaymentAnswers(
	form: Record<string, unknown>,
	keys: readonly string[],
	limits?: ReadonlyMap<string, Minor>,
	money: (n: number) => string = formatMinor
): Checked<Map<string, PaymentChoice>> {
	const answers = new Map<string, PaymentChoice>();
	const problems: Problems = {};
	for (const key of keys) {
		const value = form[statusField(key)];
		if (value === 'paid' || value === 'missed') {
			answers.set(key, value);
			continue;
		}
		const limit = limits?.get(key);
		if (value !== 'part' || limit === undefined) {
			problems[statusField(key)] = 'Choose if this payment is paid.';
			continue;
		}
		const amount = checkAmount(form[partField(key)]);
		if (!amount.ok) {
			problems[partField(key)] = amount.problems.amount;
		} else if (amount.value === limit) {
			problems[partField(key)] =
				`That is all of it (${money(limit)}). Choose "Yes, paid" if you paid it all.`;
		} else if (amount.value > limit) {
			problems[partField(key)] =
				`That is more than is left to pay (${money(limit)}). Enter less than ${money(limit)}.`;
		} else {
			answers.set(key, { part: amount.value });
		}
	}
	if (Object.keys(problems).length > 0) return { ok: false, problems };
	return { ok: true, value: answers };
}
