/*
 * "Paid early" asks how much (ADR-0034), on the fixture household (ids: pay 1, rent 2, phone 3,
 * card 4, internet 5). Now is Fri 2026-10-16 at noon, UTC; the next payday is Oct 30. The card
 * minimum (6000) is due Oct 28, before it; rent (120000) is due Nov 1, after it; the phone bill
 * (4500) was due Oct 15 and is due again Nov 15.
 *  - TSK-e6eba6 the form asks how much: the whole is a whole mark, less is a part, more or a stale
 *    page is refused in plain words keeping what was typed, a part comes off one by one.
 *  - TSK-817dfa a part comes off the number at once, and taking it off puts it back.
 *  - TSK-068ff0 the wording: "left of", "unpaid from", "held back now", "Still owed from before".
 */
import { describe, expect, it } from 'vitest';
import { parseCalDate as d } from '#lib/domain/dates.ts';
import { minor } from '#lib/domain/money.ts';
import { checkIn, owner, paymentConfirmation } from '#lib/server/db/schema.ts';
import { freshDb } from '#lib/server/db/testing.ts';
import { buildHome, computeSafe } from './home.ts';
import {
	markPaidEarlyFromHome,
	NOT_BEFORE_PAYDAY,
	PART_UNDER_MARK,
	payEarly,
	takeOffPart
} from './homeMark.ts';
import { buildPlan } from './planView.ts';
import { seedHousehold } from './seed.ts';
import { addItem, listPaidParts, listItems, PART_STALE, setBalance } from './store.ts';

const T0 = new Date('2026-10-16T12:00:00Z');
const RENT = 2;
const PHONE = 3;
const CARD = 4;

async function household() {
	const db = await freshDb();
	await db.insert(owner).values({ id: 1 });
	await seedHousehold(db, { production: false, now: T0, loans: false });
	await setBalance(db, 1, minor(150000), d('2026-10-02'), new Date('2026-10-02T09:00:00Z'));
	return db;
}
type Db = Awaited<ReturnType<typeof household>>;

const pay = (itemId: number, originalDate: string, amount: string, shownLeft: number) => ({
	itemId: String(itemId),
	originalDate,
	paid: 'yes',
	amount,
	shownLeft: String(shownLeft)
});

const home = async (db: Db) => {
	const h = await buildHome(db, 1, T0);
	if (h.state !== 'ready') throw new Error(h.state);
	return h;
};

const rows = async (db: Db) => listPaidParts(db, 1, await listItems(db, 1), 'UTC');

async function planLine(db: Db, itemId: number, originalDate: string) {
	const page = await buildPlan(db, 1, T0);
	if (page.state !== 'ready') throw new Error('empty plan');
	for (const p of page.paychecks) {
		const line = p.covers.find(
			(c) => c.itemId === String(itemId) && c.originalDate === originalDate
		);
		if (line) return line;
	}
	throw new Error('no such line');
}

/** A finished payday update that answered one payment "did not go out", carrying it. */
async function missed(
	db: Db,
	itemId: number,
	originalDate: string,
	amount: number,
	paidMinor: number | null = null
) {
	const [row] = await db
		.insert(checkIn)
		.values({
			ownerId: 1,
			startedAt: '2026-10-16T11:00:00.000Z',
			finishedAt: '2026-10-16T11:05:00.000Z',
			asOf: '2026-10-16'
		})
		.returning({ id: checkIn.id });
	await db.insert(paymentConfirmation).values({
		checkInId: row.id,
		itemId,
		originalDate,
		dueDate: originalDate,
		amountMinor: amount,
		status: 'missed',
		paidMinor,
		carries: true
	});
}

/** The phone bill due Oct 15 (4500) answered "did not go out". */
const phoneMissed = (db: Db) => missed(db, PHONE, '2026-10-15', 4500);

describe('TSK-e6eba6 "Paid early" asks how much', () => {
	it('offers each payment with what is left, and the whole amount is a whole mark', async () => {
		const db = await household();
		const card = (await home(db)).reserved.find((r) => r.itemId === String(CARD))!;
		expect(card).toMatchObject({ canMarkEarly: true, leftMinor: 6000, leftField: '60.00' });

		expect(await markPaidEarlyFromHome(db, 1, pay(CARD, '2026-10-28', '60.00', 6000), T0)).toEqual({
			ok: true,
			paid: true
		});
		expect(await rows(db)).toEqual([]);
		expect((await home(db)).paidEarlyLines).toEqual([expect.objectContaining({ itemId: '4' })]);
	});

	it('offers half of what is left; "another amount" pays the one typed beside it, and never an empty one', async () => {
		const db = await household();
		const card = (await home(db)).reserved.find((r) => r.itemId === String(CARD))!;
		expect(card.half).toEqual({ amount: '$30.00', field: '30.00' });
		expect(card.partPaid).toBeUndefined();

		// Left empty, it is refused and saves nothing: it is never read as the whole.
		const other = (typed: string) => ({
			...pay(CARD, '2026-10-28', 'other', 6000),
			otherAmount: typed
		});
		expect(await markPaidEarlyFromHome(db, 1, other(''), T0)).toMatchObject({
			ok: false,
			status: 400
		});
		// Too much is refused, keeping what was typed for the field beside the choice.
		expect(await markPaidEarlyFromHome(db, 1, other('70'), T0)).toMatchObject({
			ok: false,
			typed: { itemId: String(CARD), originalDate: '2026-10-28', amount: '70' }
		});
		expect(await rows(db)).toEqual([]);
		expect((await home(db)).reserved.find((r) => r.itemId === String(CARD))).toEqual(card);

		expect(await markPaidEarlyFromHome(db, 1, other('25'), T0)).toEqual({
			ok: true,
			paid: true,
			part: true
		});
		expect((await home(db)).reserved.find((r) => r.itemId === String(CARD))).toMatchObject({
			partPaid: true,
			leftMinor: 3500,
			half: { amount: '$17.50', field: '17.50' }
		});
	});

	it('a smaller amount is a part: the rest stays on the list as "left of"', async () => {
		const db = await household();
		const result = await markPaidEarlyFromHome(db, 1, pay(CARD, '2026-10-28', '25', 6000), T0);
		expect(result).toEqual({ ok: true, paid: true, part: true });
		const after = await home(db);
		const card = after.reserved.find((r) => r.itemId === String(CARD))!;
		expect(card).toMatchObject({
			amount: '$35.00',
			note: '$35.00 left of $60.00',
			leftMinor: 3500,
			leftField: '35.00'
		});
		expect(after.parts).toEqual([
			expect.objectContaining({
				text: 'Paid $25.00 early',
				name: 'Credit card minimum',
				canTakeOff: true
			})
		]);
		expect(after.paidEarlyOff).toBe('$25.00');
	});

	it('a second part may follow, never more than is left', async () => {
		const db = await household();
		await markPaidEarlyFromHome(db, 1, pay(CARD, '2026-10-28', '25', 6000), T0);
		expect(await markPaidEarlyFromHome(db, 1, pay(CARD, '2026-10-28', '10', 3500), T0)).toEqual({
			ok: true,
			paid: true,
			part: true
		});
		const refused = await markPaidEarlyFromHome(db, 1, pay(CARD, '2026-10-28', '30', 2500), T0);
		expect(refused).toEqual({
			ok: false,
			status: 400,
			problem: 'That is more than is left ($25.00).',
			typed: { itemId: '4', originalDate: '2026-10-28', amount: '30' }
		});
		expect(await rows(db)).toHaveLength(2);
		// What is left, typed in full, closes it as a whole mark.
		expect(await markPaidEarlyFromHome(db, 1, pay(CARD, '2026-10-28', '25', 2500), T0)).toEqual({
			ok: true,
			paid: true
		});
	});

	it('refuses a stale page and a bad amount in plain words, keeping what was typed, saving nothing', async () => {
		const db = await household();
		await markPaidEarlyFromHome(db, 1, pay(CARD, '2026-10-28', '25', 6000), T0);
		const stale = await markPaidEarlyFromHome(db, 1, pay(CARD, '2026-10-28', '10', 6000), T0);
		expect(stale).toMatchObject({ ok: false, problem: PART_STALE, typed: { amount: '10' } });
		const blank = await markPaidEarlyFromHome(db, 1, pay(CARD, '2026-10-28', '', 3500), T0);
		expect(blank).toMatchObject({ ok: false, status: 400, typed: { amount: '' } });
		const words = await markPaidEarlyFromHome(db, 1, pay(CARD, '2026-10-28', 'lots', 3500), T0);
		expect(words).toMatchObject({ ok: false, problem: expect.stringContaining('numbers only') });
		const forged = await markPaidEarlyFromHome(
			db,
			1,
			{ ...pay(CARD, '2026-10-28', '10', 3500), shownLeft: '' },
			T0
		);
		expect(forged).toMatchObject({ ok: false, problem: PART_STALE });
		expect(await rows(db)).toHaveLength(1);
	});

	it('the home screen still marks only a payment due before the next payday', async () => {
		const db = await household();
		expect(await markPaidEarlyFromHome(db, 1, pay(RENT, '2026-11-01', '500', 120000), T0)).toEqual({
			ok: false,
			status: 400,
			problem: NOT_BEFORE_PAYDAY,
			typed: { itemId: '2', originalDate: '2026-11-01', amount: '500' }
		});
		expect(await rows(db)).toEqual([]);
	});

	it('the plan takes a part on a later payment and shows "left of" with its part to take off', async () => {
		const db = await household();
		expect(
			await payEarly(db, 1, pay(RENT, '2026-11-01', '500.00', 120000), T0, { window: false })
		).toEqual({ ok: true, paid: true, part: true });
		const line = await planLine(db, RENT, '2026-11-01');
		expect(line).toMatchObject({
			amount: '$700.00',
			note: '$700.00 left of $1,200.00',
			canPay: true,
			leftMinor: 70000,
			leftField: '700.00',
			parts: [expect.objectContaining({ amount: '$500.00' })]
		});
	});

	it('a form without an amount (the older one) still marks the whole payment', async () => {
		const db = await household();
		expect(
			await payEarly(db, 1, { itemId: '2', originalDate: '2026-11-01', paid: 'yes' }, T0, {
				window: false
			})
		).toEqual({ ok: true, paid: true });
		expect((await planLine(db, RENT, '2026-11-01')).paidEarly).toBe(true);
	});

	it('a part is taken off one by one, and an unknown one is refused in words', async () => {
		const db = await household();
		await markPaidEarlyFromHome(db, 1, pay(CARD, '2026-10-28', '25', 6000), T0);
		await markPaidEarlyFromHome(db, 1, pay(CARD, '2026-10-28', '10', 3500), T0);
		const [first, second] = await rows(db);
		expect(await takeOffPart(db, 1, { partId: first.id }, T0)).toEqual({ ok: true });
		expect((await rows(db)).map((p) => p.id)).toEqual([second.id]);
		expect(await takeOffPart(db, 1, { partId: first.id }, T0)).toMatchObject({
			ok: false,
			problem: expect.any(String)
		});
		expect(await takeOffPart(db, 1, { partId: 'abc' }, T0)).toMatchObject({ ok: false });
	});
});

describe('TSK-817dfa a part comes off the number at once, and taking it off puts it back', () => {
	it('a part on a later payment lowers the number by what was paid; taking it off restores it', async () => {
		const db = await household();
		const before = await computeSafe(db, 1, T0);
		if (before.state !== 'ready') throw new Error(before.state);
		await payEarly(db, 1, pay(RENT, '2026-11-01', '500', 120000), T0, { window: false });
		const during = await computeSafe(db, 1, T0);
		if (during.state !== 'ready') throw new Error(during.state);
		expect(during.result.amount).toBe(before.result.amount - 50000);
		const [part] = await rows(db);
		expect(await takeOffPart(db, 1, { partId: part.id }, T0)).toEqual({ ok: true });
		const after = await computeSafe(db, 1, T0);
		if (after.state !== 'ready') throw new Error(after.state);
		expect(after.result.amount).toBe(before.result.amount);
	});

	it('a part on a bill kept aside moves money from "kept aside" to "paid early" and back', async () => {
		const db = await household();
		const before = await home(db);
		await markPaidEarlyFromHome(db, 1, pay(CARD, '2026-10-28', '25', 6000), T0);
		const during = await home(db);
		expect(during.amount).toBe(before.amount);
		expect(during.reservedTotal).not.toBe(before.reservedTotal);
		const [part] = await rows(db);
		await takeOffPart(db, 1, { partId: part.id }, T0);
		expect(await home(db)).toEqual(before);
	});
});

describe('TSK-068ff0 what is unpaid reads as "unpaid from" on the plan and the home screen', () => {
	it('a payment not paid carries into the next one, in words, and is held back now', async () => {
		const db = await household();
		const before = await computeSafe(db, 1, T0);
		if (before.state !== 'ready') throw new Error(before.state);
		await phoneMissed(db);
		const line = await planLine(db, PHONE, '2026-11-15');
		expect(line).toMatchObject({
			amount: '$90.00',
			note: '$45.00 + $45.00 unpaid from Oct 15',
			carryHeldNow: '$45.00 of it is held back from your number now'
		});
		const after = await home(db);
		const held = after.reserved.find((r) => r.carry);
		expect(held).toMatchObject({
			name: 'Phone',
			amount: '$45.00',
			note: '$45.00 unpaid from Oct 15, held back now'
		});
		expect(held?.canMarkEarly).toBeUndefined();
		const now = await computeSafe(db, 1, T0);
		if (now.state !== 'ready') throw new Error(now.state);
		// The Oct 15 payment was already held back (after the balance); the carry moves it, not doubles it.
		expect(now.result.amount).toBe(before.result.amount);
	});

	it('a whole mark that pays the carry says what it paid and where it came from', async () => {
		const db = await household();
		await phoneMissed(db);
		expect(
			await payEarly(db, 1, pay(PHONE, '2026-11-15', '90.00', 9000), T0, { window: false })
		).toEqual({ ok: true, paid: true });
		const line = await planLine(db, PHONE, '2026-11-15');
		expect(line).toMatchObject({
			paidEarly: true,
			note: 'Paid early: $90.00 ($45.00 + $45.00 from Oct 15)'
		});
	});

	it('a carry in no listed paycheck shows above them as still owed from before', async () => {
		const db = await household();
		await phoneMissed(db);
		// The phone bill ends before its next payment: nothing left to carry into.
		await db.execute(
			(await import('drizzle-orm'))
				.sql`update payday.schedule_item set ends_on = '2026-10-31' where id = ${PHONE}`
		);
		const page = await buildPlan(db, 1, T0);
		if (page.state !== 'ready') throw new Error('empty');
		expect(page.owed).toEqual([
			expect.objectContaining({
				name: 'Phone',
				amount: '$45.00',
				text: '$45.00 unpaid from Oct 15'
			})
		]);
	});
});

describe('TSK-817dfa what a whole mark paid adds up with its parts, and Take off never does nothing', () => {
	it('(a) $25 then the $35 rest: one paid-early line of $60.00, the part inside it, Take off refused until Undo', async () => {
		const db = await household();
		const before = await computeSafe(db, 1, T0);
		if (before.state !== 'ready') throw new Error(before.state);
		await markPaidEarlyFromHome(db, 1, pay(CARD, '2026-10-28', '25', 6000), T0);
		expect(await markPaidEarlyFromHome(db, 1, pay(CARD, '2026-10-28', '35', 3500), T0)).toEqual({
			ok: true,
			paid: true
		});
		const h = await home(db);
		// 25.00 + 35.00 = 60.00, shown once, and "less $60.00 you paid early" says the same.
		expect(h.paidEarlyLines).toEqual([expect.objectContaining({ itemId: '4', amount: '$60.00' })]);
		expect(h.paidEarlyOff).toBe('$60.00');
		expect(h.parts).toEqual([]);
		const [part] = await rows(db);
		expect(await takeOffPart(db, 1, { partId: part.id }, T0)).toEqual({
			ok: false,
			problem: PART_UNDER_MARK
		});
		expect(await rows(db)).toHaveLength(1);
		const during = await computeSafe(db, 1, T0);
		if (during.state !== 'ready') throw new Error(during.state);
		expect(during.result.amount).toBe(before.result.amount);

		// Undo the whole mark: the part is back, with its Take off, and taking it off restores it all.
		await markPaidEarlyFromHome(db, 1, { itemId: '4', originalDate: '2026-10-28', paid: 'no' }, T0);
		const undone = await home(db);
		expect(undone.parts).toEqual([expect.objectContaining({ id: part.id, canTakeOff: true })]);
		expect(undone.reserved.find((r) => r.itemId === '4')?.note).toBe('$35.00 left of $60.00');
		expect(await takeOffPart(db, 1, { partId: part.id }, T0)).toEqual({ ok: true });
		expect((await home(db)).parts).toEqual([]);
		const after = await computeSafe(db, 1, T0);
		if (after.state !== 'ready') throw new Error(after.state);
		expect(after.result.amount).toBe(before.result.amount);
	});

	it('(b) the plan offers no Take off under a whole mark, and offers it again after Undo', async () => {
		const db = await household();
		await payEarly(db, 1, pay(RENT, '2026-11-01', '500', 120000), T0, { window: false });
		await payEarly(db, 1, pay(RENT, '2026-11-01', '700', 70000), T0, { window: false });
		const marked = await planLine(db, RENT, '2026-11-01');
		expect(marked).toMatchObject({ paid: true, paidEarly: true, parts: [] });
		await payEarly(db, 1, { itemId: '2', originalDate: '2026-11-01', paid: 'no' }, T0, {
			window: false
		});
		expect((await planLine(db, RENT, '2026-11-01')).parts).toHaveLength(1);
	});

	it('(c) $50 unpaid on Oct 9 carries into Oct 23 as $100.00; a whole mark of $100.00 shows $100.00 paid', async () => {
		const db = await household();
		const gym = await addItem(db, 1, {
			kind: 'bill',
			name: 'Gym',
			amount: minor(5000),
			rule: { kind: 'every14', anchor: d('2026-10-09') },
			startsOn: d('2026-09-01')
		});
		const id = Number(gym.id);
		await missed(db, id, '2026-10-09', 5000);
		const line = (await home(db)).reserved.find((r) => r.itemId === gym.id)!;
		expect(line).toMatchObject({ amount: '$100.00', note: '$50.00 + $50.00 unpaid from Oct 9' });
		expect(await markPaidEarlyFromHome(db, 1, pay(id, '2026-10-23', '100', 10000), T0)).toEqual({
			ok: true,
			paid: true
		});
		const h = await home(db);
		expect(h.paidEarlyOff).toBe('$100.00');
		expect(h.paidEarlyLines).toEqual([
			expect.objectContaining({ itemId: gym.id, amount: '$100.00' })
		]);
	});

	it('wording: a part that already paid the carry does not leave it "unpaid from" on the plan', async () => {
		const db = await household();
		await phoneMissed(db);
		// Nov 15 is due $45 + $45 carried = $90; a $50 part pays the carry first.
		await payEarly(db, 1, pay(PHONE, '2026-11-15', '50', 9000), T0, { window: false });
		expect((await planLine(db, PHONE, '2026-11-15')).note).toBe('$40.00 left of $90.00');
	});

	it('a payment answered at the update shows what was paid on it once; none paid, no line', async () => {
		const db = await household();
		// Rent (Nov 1, $1,200.00) answered "paid part": $500.00 went out, $700.00 carries to Dec 1.
		await missed(db, RENT, '2026-11-01', 120000, 50000);
		const paid = await planLine(db, RENT, '2026-11-01');
		expect(paid).toMatchObject({ answered: true, amount: '$500.00', canPay: false });
		expect((await planLine(db, RENT, '2026-12-01')).note).toBe(
			'$1,200.00 + $700.00 unpaid from Nov 1'
		);
	});

	it('a payment answered "not paid" has no line of its own: it is all in the next payment', async () => {
		const db = await household();
		await missed(db, RENT, '2026-11-01', 120000);
		await expect(planLine(db, RENT, '2026-11-01')).rejects.toThrow('no such line');
		expect((await planLine(db, RENT, '2026-12-01')).note).toBe(
			'$1,200.00 + $1,200.00 unpaid from Nov 1'
		);
	});
});
