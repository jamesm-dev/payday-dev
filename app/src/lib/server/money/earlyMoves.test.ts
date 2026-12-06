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
import type { Item } from '#lib/domain/schedule.ts';
import { freshDb } from '#lib/server/db/testing.ts';
import { computeSafe } from './home.ts';
import { setPayEnd } from './rhythm.ts';
import { seedHousehold } from './seed.ts';
import {
	EDIT_REFUSED_EARLY,
	END_REFUSED_EARLY,
	getItem,
	MOVE_REFUSED_EARLY,
	removeOverride,
	setBalance,
	setItemEnd,
	setOverride,
	setPaidMark,
	updateItem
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

describe('TSK-cbf998 editing how a bill repeats under its early mark', () => {
	async function edit(db: Db, change: (rent: Item) => Omit<Item, 'id'>) {
		const rent = (await getItem(db, 1, RENT))!;
		return updateItem(db, 1, RENT, change(rent));
	}
	const day = (n: number) => (r: Item) => ({ ...r, rule: { kind: 'monthly' as const, day: n } });

	it('refuses a day that removes the marked payment or puts it before the mark; the number holds', async () => {
		const db = await moved();
		// Day 2 and 15 both leave November's payment (originally Nov 1) without a place.
		for (const n of [2, 15]) {
			expect(await edit(db, day(n))).toEqual({ ok: false, message: EDIT_REFUSED_EARLY });
		}
		expect((await getItem(db, 1, RENT))!.rule).toEqual({ kind: 'monthly', day: 1 });
		expect(await number(db)).toBe(HELD);
	});

	it('allows an edit that keeps the marked payment early', async () => {
		const db = await moved();
		const r = await edit(db, (rent) => ({ ...rent, amount: minor(130000) }));
		expect(r).toEqual({ ok: true, changed: true });
		expect((await getItem(db, 1, RENT))!.amount).toBe(130000);
	});

	it('refuses an end date before the marked payment, and allows one after', async () => {
		const db = await moved();
		expect(await edit(db, (r) => ({ ...r, endsOn: d('2026-10-30') }))).toEqual({
			ok: false,
			message: EDIT_REFUSED_EARLY
		});
		expect(await edit(db, (r) => ({ ...r, endsOn: d('2027-06-30') }))).toEqual({
			ok: true,
			changed: true
		});
	});

	it('allows the edit once the mark is off, and when the mark is only a label', async () => {
		const off = await moved();
		await setPaidMark(off, 1, RENT, DUE, false, NOW);
		expect(await edit(off, day(15))).toEqual({ ok: true, changed: true });

		const label = await moved();
		await setPaidMark(label, 1, RENT, DUE, false, NOW);
		await setPaidMark(label, 1, RENT, DUE, true, new Date('2026-11-12T09:00:00Z'));
		expect(await edit(label, day(15))).toEqual({ ok: true, changed: true });
	});

	it('returns changed false for an item that is not the owner’s', async () => {
		const db = await moved();
		const rent = (await getItem(db, 1, RENT))!;
		expect(await updateItem(db, 1, 999, rent)).toEqual({ ok: true, changed: false });
	});
});

describe('TSK-cbf998 ending a bill under its early mark', () => {
	const NOV1 = d('2026-11-01');
	const TODAY = new Date('2026-10-31T12:00:00Z');

	/** Rent due Nov 1, balance read Oct 29, rent marked paid early on Oct 30, today Oct 31. */
	async function paidAhead(markedAt = '2026-10-30T12:00:00Z') {
		const db = await freshDb();
		await db.insert(owner).values({ id: 1 });
		await seedHousehold(db, { production: false, now: TODAY, loans: false });
		await setBalance(db, 1, minor(500000), d('2026-10-29'), new Date('2026-10-29T12:00:00Z'));
		await setPaidMark(db, 1, RENT, NOV1, true, new Date(markedAt));
		return db;
	}
	async function numberOn(db: Db) {
		const c = await computeSafe(db, 1, TODAY);
		if (c.state !== 'ready') throw new Error(c.state);
		return c.result.amount;
	}

	it('refuses an end date before the marked payment, naming the date to end on; the number holds', async () => {
		const db = await paidAhead();
		const before = await numberOn(db);
		const message = END_REFUSED_EARLY(NOV1);
		expect(message).toBe(
			'The payment first due Sun, Nov 1 2026 is marked paid early. End this bill on Sun, Nov 1 2026 or later, so it still counts.'
		);
		expect(await setItemEnd(db, 1, RENT, d('2026-10-31'))).toEqual({ ok: false, message });
		expect(await setPayEnd(db, 1, RENT, d('2026-10-31'))).toEqual({ ok: false, problem: message });
		expect((await getItem(db, 1, RENT))!.endsOn).toBeUndefined();
		expect(await numberOn(db)).toBe(before);
	});

	it('allows ending on the marked payment’s day or later, and resuming', async () => {
		const db = await paidAhead();
		const before = await numberOn(db);
		expect(await setPayEnd(db, 1, RENT, NOV1)).toEqual({ ok: true });
		expect(await numberOn(db)).toBe(before);
		expect(await setItemEnd(db, 1, RENT, d('2026-12-31'))).toEqual({ ok: true, changed: true });
		expect(await setPayEnd(db, 1, RENT, null)).toEqual({ ok: true });
		expect((await getItem(db, 1, RENT))!.endsOn).toBeUndefined();
	});

	it('refuses ending a moved payment before its original date, and allows that date', async () => {
		const db = await moved();
		expect(await setPayEnd(db, 1, RENT, d('2026-10-31'))).toEqual({
			ok: false,
			problem: END_REFUSED_EARLY(DUE)
		});
		expect(await number(db)).toBe(HELD);
		expect(await setPayEnd(db, 1, RENT, DUE)).toEqual({ ok: true });
		expect(await number(db)).toBe(HELD);
	});

	it('a mark made on or after the due date is a label and does not block ending', async () => {
		const db = await paidAhead('2026-11-02T12:00:00Z');
		expect(await setItemEnd(db, 1, RENT, d('2026-10-31'))).toEqual({ ok: true, changed: true });
	});

	it('ends freely once the mark is off', async () => {
		const db = await paidAhead();
		await setPaidMark(db, 1, RENT, NOV1, false, TODAY);
		expect(await setPayEnd(db, 1, RENT, d('2026-10-31'))).toEqual({ ok: true });
	});
});
