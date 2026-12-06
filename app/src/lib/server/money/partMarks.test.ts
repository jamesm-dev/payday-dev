/*
 * Part payments on the server (ADR-0034), on the fixture household (ids: pay 1, rent 2, phone 3,
 * card 4, internet 5). Now is Fri 2026-10-16 at noon, UTC. Rent (120000) is due Nov 1; the phone
 * bill (4500) was due Oct 15 and is due again Nov 15; the card minimum (6000) is due Oct 28.
 *  - TSK-e6eba6 a part is added, listed and removed; refused when it is too big, stale, not early,
 *    after a whole mark, or on someone else's bill; a skip or a move is refused while a part stands.
 *  - TSK-d69f36 the payday update's answers read as carry answers only when they carry; old rows
 *    read as before.
 */
import { describe, expect, it } from 'vitest';
import { parseCalDate as d } from '#lib/domain/dates.ts';
import { minor } from '#lib/domain/money.ts';
import { checkIn, owner, paymentConfirmation } from '#lib/server/db/schema.ts';
import { freshDb, ownerRow } from '#lib/server/db/testing.ts';
import { listOutstanding } from './checkin.ts';
import { seedHousehold } from './seed.ts';
import { addItem } from './store.ts';
import {
	addPaidPart,
	listCarryAnswers,
	listItems,
	listPaidParts,
	listOverrides,
	MOVE_REFUSED_PART,
	paidOccurrences,
	PART_REMOVE_ANSWERED,
	PART_REMOVE_PAST,
	PART_STALE,
	removeOverride,
	removePaidPart,
	setItemEnd,
	setBalance,
	setOverride,
	setPaidMark,
	SKIP_REFUSED_PART
} from './store.ts';

const T0 = new Date('2026-10-16T12:00:00Z');
const RENT = 2;
const PHONE = 3;
const CARD = 4;
const NET = 5;

async function household() {
	const db = await freshDb();
	await db.insert(owner).values({ id: 1 });
	await seedHousehold(db, { production: false, now: T0, loans: false });
	await setBalance(db, 1, minor(150000), d('2026-10-02'), new Date('2026-10-02T09:00:00Z'));
	return db;
}
type Db = Awaited<ReturnType<typeof household>>;

const part = (itemId: number, originalDate: string, amount: number, shownLeft: number) => ({
	itemId,
	originalDate: d(originalDate),
	amount: minor(amount),
	shownLeft: minor(shownLeft)
});

async function seedHouseholdFor2(db: Db) {
	const item = await addItem(db, 2, {
		kind: 'bill',
		name: 'Gym',
		amount: minor(3000),
		rule: { kind: 'monthly', day: 20 },
		startsOn: d('2026-01-01')
	});
	return [item];
}

async function parts(db: Db) {
	return listPaidParts(db, 1, await listItems(db, 1), 'UTC');
}

type Answer = {
	itemId: number;
	originalDate: string;
	amount: number;
	status: 'paid' | 'missed';
	paidMinor?: number | null;
	carries?: boolean;
};

/** A check-in, finished at `finishedAt` (or open when null), with these answers. */
async function checkInWith(db: Db, finishedAt: string | null, answers: Answer[]) {
	const [row] = await db
		.insert(checkIn)
		.values({
			ownerId: 1,
			startedAt: '2026-10-16T11:00:00.000Z',
			finishedAt,
			asOf: '2026-10-16'
		})
		.returning({ id: checkIn.id });
	for (const a of answers) {
		await db.insert(paymentConfirmation).values({
			checkInId: row.id,
			itemId: a.itemId,
			originalDate: a.originalDate,
			dueDate: a.originalDate,
			amountMinor: a.amount,
			status: a.status,
			paidMinor: a.paidMinor ?? null,
			carries: a.carries ?? false
		});
	}
}

describe('TSK-e6eba6 adding a part', () => {
	it('saves a part, lists it with the day it was paid, and a second one', async () => {
		const db = await household();
		const first = await addPaidPart(db, 1, part(RENT, '2026-11-01', 50000, 120000), T0);
		expect(first.ok).toBe(true);
		const second = await addPaidPart(
			db,
			1,
			part(RENT, '2026-11-01', 70000, 70000),
			new Date('2026-10-17T01:00:00Z')
		);
		expect(second.ok).toBe(true);
		const listed = await parts(db);
		expect(listed).toEqual([
			{
				id: expect.any(String),
				itemId: '2',
				originalDate: '2026-11-01',
				amount: 50000,
				paidOn: '2026-10-16',
				markedAt: '2026-10-16T12:00:00.000Z'
			},
			expect.objectContaining({ amount: 70000, paidOn: '2026-10-17' })
		]);
		// Nothing is left now, so a third is refused.
		const third = await addPaidPart(db, 1, part(RENT, '2026-11-01', 100, 0), T0);
		expect(third.ok).toBe(false);
		expect(await parts(db)).toHaveLength(2);
	});

	it('refuses more than is left, and saves nothing', async () => {
		const db = await household();
		const r = await addPaidPart(db, 1, part(RENT, '2026-11-01', 120001, 120000), T0);
		expect(r).toMatchObject({ ok: false, message: expect.stringMatching(/more than is left \(/) });
		expect(await parts(db)).toEqual([]);
	});

	it('refuses an amount that is not above zero', async () => {
		const db = await household();
		for (const amount of [0, -5]) {
			const r = await addPaidPart(db, 1, part(RENT, '2026-11-01', amount, 120000), T0);
			expect(r.ok).toBe(false);
		}
		expect(await parts(db)).toEqual([]);
	});

	it('refuses a page that is out of date (a double tap), and saves nothing more', async () => {
		const db = await household();
		await addPaidPart(db, 1, part(RENT, '2026-11-01', 50000, 120000), T0);
		const again = await addPaidPart(db, 1, part(RENT, '2026-11-01', 50000, 120000), T0);
		expect(again).toEqual({ ok: false, message: PART_STALE });
		expect(await parts(db)).toHaveLength(1);
	});

	it('refuses a payment due today or already past', async () => {
		const db = await household();
		expect((await addPaidPart(db, 1, part(PHONE, '2026-10-15', 1000, 4500), T0)).ok).toBe(false);
		const onTheDay = new Date('2026-11-01T12:00:00Z');
		expect((await addPaidPart(db, 1, part(RENT, '2026-11-01', 1000, 120000), onTheDay)).ok).toBe(
			false
		);
		expect(await parts(db)).toEqual([]);
	});

	it('refuses a payment that does not exist, and pay', async () => {
		const db = await household();
		expect((await addPaidPart(db, 1, part(RENT, '2026-11-02', 1000, 120000), T0)).ok).toBe(false);
		expect((await addPaidPart(db, 1, part(1, '2026-10-30', 1000, 185000), T0)).ok).toBe(false);
		expect((await addPaidPart(db, 1, part(999, '2026-11-01', 1000, 1000), T0)).ok).toBe(false);
	});

	it('refuses while a whole early mark stands on the payment', async () => {
		const db = await household();
		await setPaidMark(db, 1, RENT, d('2026-11-01'), true, T0);
		const r = await addPaidPart(db, 1, part(RENT, '2026-11-01', 1000, 120000), T0);
		expect(r.ok).toBe(false);
		expect(await parts(db)).toEqual([]);
	});

	it("refuses another owner's bill, and leaves it alone", async () => {
		const db = await household();
		await db.insert(owner).values(ownerRow(2));
		const r = await addPaidPart(db, 2, part(RENT, '2026-11-01', 1000, 120000), T0);
		expect(r.ok).toBe(false);
		expect(await parts(db)).toEqual([]);
	});

	it('counts what was carried in from a payday update when it works out what is left', async () => {
		const db = await household();
		// The Oct 15 phone bill was answered "not paid": 4500 goes on to the Nov 15 payment.
		await checkInWith(db, '2026-10-16T11:30:00.000Z', [
			{ itemId: PHONE, originalDate: '2026-10-15', amount: 4500, status: 'missed', carries: true }
		]);
		expect((await addPaidPart(db, 1, part(PHONE, '2026-11-15', 1000, 4500), T0)).ok).toBe(false);
		expect((await addPaidPart(db, 1, part(PHONE, '2026-11-15', 9001, 9000), T0)).ok).toBe(false);
		expect((await addPaidPart(db, 1, part(PHONE, '2026-11-15', 9000, 9000), T0)).ok).toBe(true);
	});
});

describe('TSK-e6eba6 removing a part, and the writers that would make its payment vanish', () => {
	it('removes only the owner’s own part', async () => {
		const db = await household();
		await db.insert(owner).values(ownerRow(2));
		await addPaidPart(db, 1, part(RENT, '2026-11-01', 50000, 120000), T0);
		const [{ id }] = await parts(db);
		expect((await removePaidPart(db, 2, Number(id), T0)).ok).toBe(false);
		expect(await parts(db)).toHaveLength(1);
		expect((await removePaidPart(db, 1, 99999, T0)).ok).toBe(false);
		expect(await removePaidPart(db, 1, Number(id), T0)).toEqual({ ok: true });
		expect(await parts(db)).toEqual([]);
	});

	it('refuses to take a part off once the payment is due, and saves nothing', async () => {
		const db = await household();
		await addPaidPart(db, 1, part(RENT, '2026-11-01', 50000, 120000), T0);
		const [{ id }] = await parts(db);
		const onTheDay = new Date('2026-11-01T12:00:00Z');
		expect(await removePaidPart(db, 1, Number(id), onTheDay)).toEqual({
			ok: false,
			message: PART_REMOVE_PAST
		});
		expect(await parts(db)).toHaveLength(1);
	});

	it('refuses to take a part off once a payday update has answered the payment', async () => {
		const db = await household();
		await addPaidPart(db, 1, part(RENT, '2026-11-01', 50000, 120000), T0);
		await checkInWith(db, '2026-10-16T13:00:00.000Z', [
			{ itemId: RENT, originalDate: '2026-11-01', amount: 70000, status: 'missed', carries: true }
		]);
		const [{ id }] = await parts(db);
		expect(await removePaidPart(db, 1, Number(id), T0)).toEqual({
			ok: false,
			message: PART_REMOVE_ANSWERED
		});
		expect(await parts(db)).toHaveLength(1);
	});

	it('refuses a skip while a part stands, and allows it once the part is off', async () => {
		const db = await household();
		await addPaidPart(db, 1, part(RENT, '2026-11-01', 50000, 120000), T0);
		const skip = { action: 'skip', originalDate: d('2026-11-01') } as const;
		expect(await setOverride(db, 1, RENT, skip)).toEqual({ ok: false, message: SKIP_REFUSED_PART });
		expect(await listOverrides(db, 1)).toEqual([
			expect.objectContaining({ originalDate: '2026-03-15' }),
			expect.objectContaining({ originalDate: '2026-05-28' })
		]);
		const [{ id }] = await parts(db);
		await removePaidPart(db, 1, Number(id), T0);
		expect(await setOverride(db, 1, RENT, skip)).toEqual({ ok: true });
	});

	it('refuses a change that moves the date while a part stands; a new amount is allowed', async () => {
		const db = await household();
		await addPaidPart(db, 1, part(RENT, '2026-11-01', 50000, 120000), T0);
		const move = {
			action: 'change',
			originalDate: d('2026-11-01'),
			date: d('2026-11-03')
		} as const;
		expect(await setOverride(db, 1, RENT, move)).toEqual({ ok: false, message: MOVE_REFUSED_PART });
		const sameDay = { ...move, date: d('2026-11-01'), amount: minor(130000) };
		expect(await setOverride(db, 1, RENT, sameDay)).toEqual({ ok: true });
		const amountOnly = {
			action: 'change',
			originalDate: d('2026-11-01'),
			amount: minor(125000)
		} as const;
		expect(await setOverride(db, 1, RENT, amountOnly)).toEqual({ ok: true });
	});

	it('still lets a payment with no part be skipped or moved', async () => {
		const db = await household();
		await addPaidPart(db, 1, part(RENT, '2026-11-01', 50000, 120000), T0);
		expect(
			await setOverride(db, 1, PHONE, {
				action: 'change',
				originalDate: d('2026-11-15'),
				date: d('2026-11-17')
			})
		).toEqual({ ok: true });
		expect(
			await setOverride(db, 1, PHONE, { action: 'skip', originalDate: d('2026-12-15') })
		).toEqual({ ok: true });
	});
});

describe('TSK-e6eba6 a moved payment with parts cannot slip back to its rule date', () => {
	async function moved() {
		const db = await household();
		const move = {
			action: 'change',
			originalDate: d('2026-11-01'),
			date: d('2026-11-05')
		} as const;
		expect(await setOverride(db, 1, RENT, move)).toEqual({ ok: true });
		const r = await addPaidPart(db, 1, part(RENT, '2026-11-01', 50000, 120000), T0);
		expect(r.ok).toBe(true);
		return { db, move };
	}

	it('refuses a change with no date (the save would write none), and an Undo', async () => {
		const { db } = await moved();
		const amountOnly = {
			action: 'change',
			originalDate: d('2026-11-01'),
			amount: minor(125000)
		} as const;
		expect(await setOverride(db, 1, RENT, amountOnly)).toEqual({
			ok: false,
			message: MOVE_REFUSED_PART
		});
		expect(await removeOverride(db, 1, RENT, d('2026-11-01'))).toEqual({
			ok: false,
			message: MOVE_REFUSED_PART
		});
		const held = (await listOverrides(db, 1)).find((o) => o.originalDate === '2026-11-01');
		expect(held).toMatchObject({ action: 'change', date: '2026-11-05' });
	});

	it('still allows the same date again, and an Undo once the part is off', async () => {
		const { db, move } = await moved();
		expect(await setOverride(db, 1, RENT, { ...move, amount: minor(125000) })).toEqual({
			ok: true
		});
		const [{ id }] = await parts(db);
		await removePaidPart(db, 1, Number(id), T0);
		expect(await removeOverride(db, 1, RENT, d('2026-11-01'))).toEqual({ ok: true, removed: true });
	});
});

describe('TSK-e6eba6 a part whose payment no longer exists', () => {
	it('can be taken off when no update answered it, and not when one did', async () => {
		const db = await household();
		await addPaidPart(db, 1, part(RENT, '2026-11-01', 50000, 120000), T0);
		await setItemEnd(db, 1, RENT, d('2026-10-20'));
		const [{ id }] = await parts(db);
		await checkInWith(db, '2026-10-16T13:00:00.000Z', [
			{ itemId: RENT, originalDate: '2026-11-01', amount: 70000, status: 'missed', carries: true }
		]);
		expect(await removePaidPart(db, 1, Number(id), T0)).toEqual({
			ok: false,
			message: PART_REMOVE_ANSWERED
		});
		const other = await household();
		await addPaidPart(other, 1, part(RENT, '2026-11-01', 50000, 120000), T0);
		await setItemEnd(other, 1, RENT, d('2026-10-20'));
		const [{ id: id2 }] = await parts(other);
		expect(await removePaidPart(other, 1, Number(id2), T0)).toEqual({ ok: true });
	});
});

describe('TSK-d69f36 one reading of "the latest answer"', () => {
	it('an older check-in with a higher id does not win, in either reader', async () => {
		const db = await household();
		// Finished later but started first: it has the lower id.
		await checkInWith(db, '2026-10-16T12:30:00.000Z', [
			{ itemId: PHONE, originalDate: '2026-10-15', amount: 4500, status: 'missed', carries: true }
		]);
		await checkInWith(db, '2026-10-16T11:30:00.000Z', [
			{ itemId: PHONE, originalDate: '2026-10-15', amount: 4500, status: 'missed' }
		]);
		const items = await listItems(db, 1);
		expect(await listOutstanding(db, 1, items)).toEqual([]);
		expect(await listCarryAnswers(db, 1, items)).toHaveLength(1);
	});

	it("never shows another owner's carrying answer", async () => {
		const db = await household();
		await db.insert(owner).values(ownerRow(2));
		await checkInWith(db, '2026-10-16T11:30:00.000Z', [
			{ itemId: PHONE, originalDate: '2026-10-15', amount: 4500, status: 'missed', carries: true }
		]);
		const two = await seedHouseholdFor2(db);
		expect(await listCarryAnswers(db, 2, two)).toEqual([]);
		expect(await listCarryAnswers(db, 2, await listItems(db, 1))).toEqual([]);
	});
});

describe('TSK-d69f36 a payday update’s answers, read by the engine and by the old reading', () => {
	it('maps paid, a part and not paid; ignores open check-ins and old rows', async () => {
		const db = await household();
		const finished = '2026-10-16T11:30:00.000Z';
		await checkInWith(db, finished, [
			{ itemId: PHONE, originalDate: '2026-10-15', amount: 4500, status: 'paid', carries: true },
			{
				itemId: CARD,
				originalDate: '2026-10-28',
				amount: 6000,
				status: 'missed',
				paidMinor: 2000,
				carries: true
			},
			{ itemId: NET, originalDate: '2026-10-31', amount: 5500, status: 'missed', carries: true },
			// An old row: no carry answer.
			{ itemId: RENT, originalDate: '2026-10-01', amount: 120000, status: 'missed' }
		]);
		// An unfinished check-in's answers are not answers yet.
		await checkInWith(db, null, [
			{ itemId: RENT, originalDate: '2026-11-01', amount: 120000, status: 'paid', carries: true }
		]);
		const items = await listItems(db, 1);
		expect(await listCarryAnswers(db, 1, items)).toEqual([
			{ itemId: '3', originalDate: '2026-10-15', asked: 4500, paid: 4500, answeredAt: finished },
			{ itemId: '4', originalDate: '2026-10-28', asked: 6000, paid: 2000, answeredAt: finished },
			{ itemId: '5', originalDate: '2026-10-31', asked: 5500, paid: 0, answeredAt: finished }
		]);
	});

	it('takes the latest finished answer for a payment, and drops it when that one is old', async () => {
		const db = await household();
		await checkInWith(db, '2026-10-16T11:00:00.000Z', [
			{ itemId: PHONE, originalDate: '2026-10-15', amount: 4500, status: 'missed', carries: true }
		]);
		await checkInWith(db, '2026-10-16T11:30:00.000Z', [
			{ itemId: PHONE, originalDate: '2026-10-15', amount: 4500, status: 'paid', carries: true }
		]);
		const items = await listItems(db, 1);
		expect(await listCarryAnswers(db, 1, items)).toEqual([
			expect.objectContaining({ itemId: '3', paid: 4500 })
		]);
		// An old-style answer given later (the old code, still running during a deploy) is the latest.
		await checkInWith(db, '2026-10-16T11:45:00.000Z', [
			{ itemId: PHONE, originalDate: '2026-10-15', amount: 4500, status: 'missed' }
		]);
		expect(await listCarryAnswers(db, 1, items)).toEqual([]);
	});

	it('listOutstanding ignores rows that carry, and they still outrank an older missed row', async () => {
		const db = await household();
		await checkInWith(db, '2026-10-16T11:00:00.000Z', [
			{ itemId: PHONE, originalDate: '2026-10-15', amount: 4500, status: 'missed' },
			{ itemId: NET, originalDate: '2026-09-30', amount: 5500, status: 'missed' }
		]);
		await checkInWith(db, '2026-10-16T11:30:00.000Z', [
			{ itemId: CARD, originalDate: '2026-10-28', amount: 6000, status: 'missed', carries: true },
			{ itemId: NET, originalDate: '2026-09-30', amount: 5500, status: 'missed', carries: true }
		]);
		const items = await listItems(db, 1);
		const left = await listOutstanding(db, 1, items);
		expect(left.map((o) => [o.itemId, o.originalDate])).toEqual([['3', '2026-10-15']]);
	});

	it('a part answer (missed, with an amount) never counts as paid', async () => {
		const db = await household();
		await checkInWith(db, '2026-10-16T11:30:00.000Z', [
			{
				itemId: CARD,
				originalDate: '2026-10-28',
				amount: 6000,
				status: 'missed',
				paidMinor: 2000,
				carries: true
			},
			{ itemId: PHONE, originalDate: '2026-10-15', amount: 4500, status: 'paid', carries: true }
		]);
		const paid = await paidOccurrences(db, 1, await listItems(db, 1));
		expect([...paid]).toEqual(['3|2026-10-15']);
	});
});
