/*
 * TSK-cbf998 a date change or an Undo is refused while a whole early mark stands on the payment and
 * the new due date would be on or before the day the mark was made: the mark would become a label,
 * and a bill the balance does not yet hold would count nowhere (the number too high by the bill).
 * Fixture household (rent 2, 120,000 monthly on the 1st). Rent is moved to Nov 10; the balance,
 * 500,000, was read Nov 2; rent was marked paid early on Nov 3; today is Nov 4.
 */
import { describe, expect, it } from 'vitest';
import { parseCalDate as d } from '#lib/domain/dates.ts';
import { minor } from '#lib/domain/money.ts';
import { owner } from '#lib/server/db/schema.ts';
import { freshDb } from '#lib/server/db/testing.ts';
import { computeSafe } from './home.ts';
import { seedHousehold } from './seed.ts';
import {
	MOVE_REFUSED_EARLY,
	removeOverride,
	setBalance,
	setOverride,
	setPaidMark
} from './store.ts';

const RENT = 2;
const DUE = d('2026-11-01');
const NOW = new Date('2026-11-04T12:00:00Z');

async function moved() {
	const db = await freshDb();
	await db.insert(owner).values({ id: 1 });
	await seedHousehold(db, { production: false, now: NOW, loans: false });
	await setBalance(db, 1, minor(500000), d('2026-11-02'), new Date('2026-11-02T12:00:00Z'));
	expect(
		await setOverride(db, 1, RENT, { action: 'change', originalDate: DUE, date: d('2026-11-10') })
	).toEqual({ ok: true });
	await setPaidMark(db, 1, RENT, DUE, true, new Date('2026-11-03T09:00:00Z'));
	return db;
}
type Db = Awaited<ReturnType<typeof moved>>;

/**
 * The number with the rent counted as paid: 500,000 less the rent, less 6,231 the fixture sets aside
 * for its yearly and quarterly bills (the held number of the reviewer's proof, in a household without them).
 */
const HELD = 373769;

async function number(db: Db) {
	const c = await computeSafe(db, 1, NOW);
	if (c.state !== 'ready') throw new Error(c.state);
	return c.result.amount;
}

describe('TSK-cbf998 moving a payment out from under its early mark', () => {
	it('refuses the Undo, and the number does not move', async () => {
		const db = await moved();
		expect(await number(db)).toBe(HELD);
		expect(await removeOverride(db, 1, RENT, DUE)).toEqual({
			ok: false,
			message: MOVE_REFUSED_EARLY
		});
		expect(await number(db)).toBe(HELD);
	});

	it('refuses a date on or before the day the mark was made, and a change with no date', async () => {
		const db = await moved();
		for (const input of [
			{ action: 'change', originalDate: DUE, date: d('2026-11-02') },
			{ action: 'change', originalDate: DUE, date: d('2026-11-03') },
			{ action: 'change', originalDate: DUE, amount: minor(125000) }
		] as const) {
			expect(await setOverride(db, 1, RENT, input)).toEqual({
				ok: false,
				message: MOVE_REFUSED_EARLY
			});
		}
		expect(await number(db)).toBe(HELD);
	});

	it('allows a change to a date still after the mark, and the number stays', async () => {
		const db = await moved();
		expect(
			await setOverride(db, 1, RENT, { action: 'change', originalDate: DUE, date: d('2026-11-20') })
		).toEqual({ ok: true });
		expect(await number(db)).toBe(HELD);
	});

	it('lets the move through once the mark is taken off', async () => {
		const db = await moved();
		await setPaidMark(db, 1, RENT, DUE, false, NOW);
		expect(await removeOverride(db, 1, RENT, DUE)).toEqual({ ok: true, removed: true });
	});

	it('a mark made on or after the current due date is a label and blocks nothing', async () => {
		const db = await moved();
		await setPaidMark(db, 1, RENT, DUE, false, NOW);
		// Marked Nov 12, after the Nov 10 due date: a label.
		await setPaidMark(db, 1, RENT, DUE, true, new Date('2026-11-12T09:00:00Z'));
		expect(
			await setOverride(db, 1, RENT, { action: 'change', originalDate: DUE, date: d('2026-11-05') })
		).toEqual({ ok: true });
		expect(await removeOverride(db, 1, RENT, DUE)).toEqual({ ok: true, removed: true });
	});
});
