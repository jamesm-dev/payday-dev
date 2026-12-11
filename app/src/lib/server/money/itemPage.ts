/**
 * What the page of one pay, bill or loan payment (`/schedule/[id]`) and its edit page
 * (`/schedule/[id]/edit`) share: the id from the address, the item itself (a plain 404 when it is
 * not the person's), and how saved amounts and rules refill a form.
 */
import { error } from '@sveltejs/kit';
import type { Item, Rule } from '#lib/domain/schedule.ts';
import type { Db } from '#lib/server/db/open.ts';
import { getItem } from './store.ts';

/** Whole units with exactly two decimals, from integer minor units, for refilling an input. */
export function toDecimal(minorUnits: number): string {
	const sign = minorUnits < 0 ? '-' : '';
	const abs = Math.abs(minorUnits);
	return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** A rule as the form fields that say it, so a saved rule can be put through the same checks. */
export function ruleFields(rule: Rule): Record<string, string> {
	switch (rule.kind) {
		case 'monthly':
			return { repeat: 'monthly', day: String(rule.day) };
		case 'twiceMonthly':
			return { repeat: 'twiceMonthly', day: String(rule.day), day2: String(rule.day2) };
		default:
			return { repeat: rule.kind, date: rule.anchor };
	}
}

/** The item's id from the address; anything but a plain number is not found. */
export function itemId(params: { id: string }): number {
	if (!/^\d{1,9}$/.test(params.id)) error(404, 'Not found');
	return Number(params.id);
}

/** The person's own item, or a plain not-found: another person's is never told apart from none. */
export async function mustGetItem(db: Db, ownerId: number, id: number): Promise<Item> {
	const item = await getItem(db, ownerId, id);
	if (!item) error(404, 'Not found');
	return item;
}
