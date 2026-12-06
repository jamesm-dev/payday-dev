/*
 * The payday update with part payments and carried amounts (ADR-0034), end to end on the server.
 * The owner's own example, in minor units: rent is 15,000.00 (1500000) due on the 25th of each month;
 * 7,500.00 (750000) was paid early on Mon 2026-11-16. The balance is 50,000.00 (5000000) as of
 * Mon 2026-11-02, read at 09:00; pay does not land in any update here, so
 *   expected = balance - what went out.
 * Hand calculations:
 *   Update 1, Tue 2026-12-01, rent Nov 25 is asked at what is left: 1500000 - 750000 = 750000.
 *     Not paid: out = the early part only (Nov 16 is after the balance): 5000000 - 750000 = 4250000.
 *     Paid 2,000.00 (200000) of it: 4250000 - 200000 = 4050000.
 *   Update 2, Sat 2026-12-26, rent Dec 25 is asked at 1500000 + 750000 unpaid = 2250000.
 *     Paid: 4250000 - 2250000 = 2000000. Not paid: 4250000.
 *     After the 200000 part: 1500000 + 550000 = 2050000.
 *   A carry waiting on Dec 25 is asked on its own line at an update before it (Dec 10, Dec 12):
 *     part 250000 on Dec 10: 4250000 - 250000 = 4000000; the rest, 500000, paid on Dec 12:
 *     4000000 - 500000 = 3500000; then Dec 25 asks only 1500000.
 */
import { describe, expect, it } from 'vitest';
import { parseCalDate as d } from '#lib/domain/dates.ts';
import { minor } from '#lib/domain/money.ts';
import { carryPayment, checkIn, owner, paymentConfirmation } from '#lib/server/db/schema.ts';
import { freshDb } from '#lib/server/db/testing.ts';
import {
	ANSWERS_CHANGED,
	acknowledgeSpending,
	checkInContext,
	finishCheckIn,
	getOpenCheckIn,
	listOutstanding,
	paymentLines,
	saveBalanceStep,
	savePay,
	savePayments,
	startCheckIn
} from './checkin.ts';
import { carryLineKey, checkPaymentAnswers, type PaymentChoice } from './checkinForm.ts';
import { presentCheckIn, presentDone, presentHistory } from './checkinView.ts';
import { computeSafe } from './home.ts';
import {
	addItem,
	addPaidPart,
	getBalance,
	listCarryAnswers,
	listItems,
	setBalance,
	setItemEnd,
	setOverride,
	setPaidMark,
	updateItem
} from './store.ts';

const T1 = new Date('2026-12-01T12:00:00Z');
const T2 = new Date('2026-12-26T12:00:00Z');
const DEC10 = new Date('2026-12-10T12:00:00Z');
const DEC12 = new Date('2026-12-12T12:00:00Z');
const NOV25 = '2026-11-25';

async function household(since = '2026-11-02', readAt = '2026-11-02T09:00:00Z') {
	const db = await freshDb();
	await db.insert(owner).values({ id: 1 });
	await addItem(db, 1, {
		kind: 'income',
		name: 'Pay',
		amount: minor(300000),
		rule: { kind: 'every14', anchor: d('2026-11-06') },
		startsOn: d('2026-09-01')
	});
	const rent = await addItem(db, 1, {
		kind: 'bill',
		name: 'Rent',
		amount: minor(1500000),
		rule: { kind: 'monthly', day: 25 },
		startsOn: d('2026-09-25')
	});
	await setBalance(db, 1, minor(5000000), d(since), new Date(readAt));
	return { db, rent: Number(rent.id) };
}
type Db = Awaited<ReturnType<typeof household>>['db'];

/** 7,500.00 of the November rent, paid early on Nov 16. */
const payEarlyPart = (db: Db, rent: number) =>
	addPaidPart(
		db,
		1,
		{
			itemId: rent,
			originalDate: d(NOV25),
			amount: minor(750000),
			shownLeft: minor(1500000)
		},
		new Date('2026-11-16T10:00:00Z')
	);

/** An update taken to its payments step, with this balance. */
async function toPayments(db: Db, now: Date, balance: number) {
	const row = await startCheckIn(db, 1, now);
	await savePay(db, 1, row.id, { landed: false, amount: null });
	await saveBalanceStep(db, 1, row.id, now, minor(balance));
	await acknowledgeSpending(db, 1, row.id);
	return row.id;
}

async function paymentsView(db: Db, now: Date) {
	const view = await presentCheckIn(db, 1, now);
	if (!view || view.step !== 'payments') throw new Error('not at the payments step');
	return view;
}

/** The safe-to-spend number and what it reserves for the rent. */
async function rentNumber(db: Db, now: Date) {
	const c = await computeSafe(db, 1, now);
	if (c.state !== 'ready') throw new Error('no number');
	return {
		amount: c.result.amount as number,
		reserved: c.result.reserved
			.filter((r) => r.name === 'Rent')
			.map((r) => ({ date: r.date as string, amount: r.amount as number }))
	};
}

/** An update at `now` with this balance whose one answer is on the unpaid line of the rent. */
async function answerHeld(db: Db, now: Date, balance: number, held: string, choice: PaymentChoice) {
	const id = await toPayments(db, now, balance);
	await savePayments(db, 1, id, now, new Map([[held, choice]]));
	const expected = await expectedOf(db);
	const finished = await finishCheckIn(db, 1, id, now);
	return { id, expected, finished };
}

const rowsOf = async (db: Db, id: number) =>
	(await db.select().from(paymentConfirmation)).filter((r) => r.checkInId === id);
const carryRowsOf = async (db: Db, id: number) =>
	(await db.select().from(carryPayment)).filter((r) => r.checkInId === id);

const expectedOf = async (db: Db) => (await getOpenCheckIn(db, 1))!.expectedMinor;

/** A whole update: the answers to its payments, then finished. Returns the expected balance. */
async function update(
	db: Db,
	now: Date,
	balance: number,
	answers: [string, PaymentChoice][]
): Promise<number | null> {
	const id = await toPayments(db, now, balance);
	await savePayments(db, 1, id, now, new Map(answers));
	const expected = await expectedOf(db);
	await finishCheckIn(db, 1, id, now);
	return expected;
}

describe('TSK-068ff0 the owner’s example through a whole update', () => {
	it('asks 7,500 left of 15,000, shows the early part, and takes only the part off the balance', async () => {
		const { db, rent } = await household();
		expect((await payEarlyPart(db, rent)).ok).toBe(true);
		const id = await toPayments(db, T1, 4250000);
		const view = await paymentsView(db, T1);
		expect(view.lines).toMatchObject([
			{
				key: `${rent}|${NOV25}`,
				name: 'Rent',
				amount: '7,500.00',
				detail: '7,500.00 left of 15,000.00',
				held: false,
				chosen: ''
			}
		]);
		expect(view.parts).toMatchObject([{ name: 'Rent', amount: '7,500.00' }]);
		expect(view.parts[0].paidOn).toContain('Nov 16');
		// Until answered, the balance step assumed the asked 7,500 paid too: 5000000 - 750000 - 750000.
		expect(await expectedOf(db)).toBe(3500000);

		await savePayments(db, 1, id, T1, new Map([[`${rent}|${NOV25}`, 'missed']]));
		expect(await expectedOf(db)).toBe(4250000);
		const rows = await db.select().from(paymentConfirmation);
		expect(rows).toMatchObject([
			{ amountMinor: 750000, status: 'missed', paidMinor: null, carries: true }
		]);
	});

	it('answered "not paid", the next update asks 22,500: 15,000 + 7,500 unpaid from Nov 25', async () => {
		const { db, rent } = await household();
		await payEarlyPart(db, rent);
		await update(db, T1, 4250000, [[`${rent}|${NOV25}`, 'missed']]);
		expect(await listOutstanding(db, 1, await listItems(db, 1))).toEqual([]);

		await toPayments(db, T2, 4250000);
		const view = await paymentsView(db, T2);
		expect(view.lines).toHaveLength(1);
		expect(view.lines[0]).toMatchObject({ key: `${rent}|2026-12-25`, amount: '22,500.00' });
		expect(view.lines[0].goesOn).toBe(true);
		expect(view.lines[0].detail).toMatch(/^15,000\.00 \+ 7,500\.00 unpaid from .*Nov 25/);
		// Nothing is asked twice: no line of its own for what came with Dec 25.
		expect(view.lines.some((l) => l.held)).toBe(false);
		// Asked paid: 22,500 leaves; the early part is not in this window's subtractions.
		const id = (await getOpenCheckIn(db, 1))!.id;
		await savePayments(db, 1, id, T2, new Map([[`${rent}|2026-12-25`, 'paid']]));
		expect(await expectedOf(db)).toBe(4250000 - 2250000);
		const rows = await db.select().from(paymentConfirmation);
		expect(rows.find((r) => r.checkInId === id)).toMatchObject({
			amountMinor: 2250000,
			status: 'paid',
			paidMinor: null,
			carries: true
		});
	});

	it('answered "not paid" again, the balance is left alone and the next update asks it all', async () => {
		const { db, rent } = await household();
		await payEarlyPart(db, rent);
		await update(db, T1, 4250000, [[`${rent}|${NOV25}`, 'missed']]);
		const id = await toPayments(db, T2, 4250000);
		await savePayments(db, 1, id, T2, new Map([[`${rent}|2026-12-25`, 'missed']]));
		expect(await expectedOf(db)).toBe(4250000);
	});
});

describe('TSK-068ff0 paid part at the update', () => {
	it('stores the part, takes it off the balance, and carries the rest', async () => {
		const { db, rent } = await household();
		await payEarlyPart(db, rent);
		const id = await toPayments(db, T1, 4050000);
		await savePayments(db, 1, id, T1, new Map([[`${rent}|${NOV25}`, { part: minor(200000) }]]));
		expect(await expectedOf(db)).toBe(4050000);
		expect(await db.select().from(paymentConfirmation)).toMatchObject([
			{ amountMinor: 750000, status: 'missed', paidMinor: 200000, carries: true }
		]);
		// The view shows the saved part when the step is opened again.
		await finishCheckIn(db, 1, id, T1);
		const carry = await listCarryAnswers(db, 1, await listItems(db, 1));
		expect(carry).toMatchObject([{ asked: 750000, paid: 200000 }]);

		await toPayments(db, T2, 4050000);
		const view = await paymentsView(db, T2);
		expect(view.lines[0]).toMatchObject({ amount: '20,500.00' });
	});

	it('refuses a part that is zero, the whole amount or more, whatever the form says', async () => {
		const { db, rent } = await household();
		await payEarlyPart(db, rent);
		const id = await toPayments(db, T1, 4250000);
		const key = `${rent}|${NOV25}`;
		for (const part of [0, 750000, 900000]) {
			await expect(
				savePayments(db, 1, id, T1, new Map([[key, { part: minor(part) }]]))
			).rejects.toThrow(ANSWERS_CHANGED);
		}
		expect(await db.select().from(paymentConfirmation)).toEqual([]);
	});

	it('the form check says it in plain words and keeps what was typed', () => {
		const limits = new Map([['3|2026-11-25', minor(750000)]]);
		const form = (part: string, status = 'part') => ({
			'status:3|2026-11-25': status,
			'part:3|2026-11-25': part
		});
		const check = (f: Record<string, unknown>) =>
			checkPaymentAnswers(f, ['3|2026-11-25'], limits, (n) => `${n / 100}`);
		expect(check(form('2,000'))).toEqual({
			ok: true,
			value: new Map([['3|2026-11-25', { part: 200000 }]])
		});
		expect(check(form('7,500'))).toMatchObject({
			ok: false,
			problems: { 'part:3|2026-11-25': expect.stringContaining('all of it') }
		});
		expect(check(form('9,000'))).toMatchObject({
			ok: false,
			problems: { 'part:3|2026-11-25': expect.stringContaining('more than is left') }
		});
		expect(check(form('0'))).toMatchObject({
			ok: false,
			problems: { 'part:3|2026-11-25': 'Enter an amount above zero.' }
		});
		expect(check(form(''))).toMatchObject({ ok: false });
		// Paid and not paid need no amount; anything else is no answer.
		expect(check(form('', 'paid'))).toMatchObject({ ok: true });
		expect(check(form('', 'maybe'))).toMatchObject({
			ok: false,
			problems: { 'status:3|2026-11-25': 'Choose if this payment is paid.' }
		});
	});
});

describe('TSK-068ff0 an unpaid amount on a line of its own, settled by re-answering its payment', () => {
	/** Update 1 leaves 7,500 unpaid, carrying to Dec 25, which is still ahead on Dec 10. */
	async function withCarry() {
		const { db, rent } = await household();
		await payEarlyPart(db, rent);
		await update(db, T1, 4250000, [[`${rent}|${NOV25}`, 'missed']]);
		return { db, rent };
	}

	it('is paid in two steps: part now, the rest later, and then Dec 25 asks only 15,000', async () => {
		const { db, rent } = await withCarry();
		const held = carryLineKey({ itemId: String(rent), originalDate: NOV25 });

		const first = await toPayments(db, DEC10, 4000000);
		const view = await paymentsView(db, DEC10);
		expect(view.lines).toMatchObject([
			{ key: held, name: 'Rent', amount: '7,500.00', held: true, chosen: '' }
		]);
		expect(view.lines[0].detail).toMatch(/^7,500\.00 still unpaid from .*Nov 25.*$/);
		await savePayments(db, 1, first, DEC10, new Map([[held, { part: minor(250000) }]]));
		expect(await expectedOf(db)).toBe(4000000);
		// The unpaid line is settled in a row of its own; the answer it came from is not rewritten.
		expect(await rowsOf(db, first)).toEqual([]);
		expect(await carryRowsOf(db, first)).toMatchObject([
			{ itemId: rent, sourceDate: NOV25, amountMinor: 250000 }
		]);
		await finishCheckIn(db, 1, first, DEC10);

		const second = await toPayments(db, DEC12, 4000000);
		const again = await paymentsView(db, DEC12);
		expect(again.lines).toMatchObject([{ key: held, amount: '5,000.00', held: true }]);
		await savePayments(db, 1, second, DEC12, new Map([[held, 'paid']]));
		expect(await expectedOf(db)).toBe(3500000);
		// 5,000 was left: that is what this update paid on the line.
		expect(await rowsOf(db, second)).toEqual([]);
		expect(await carryRowsOf(db, second)).toMatchObject([
			{ itemId: rent, sourceDate: NOV25, amountMinor: 500000 }
		]);
		await finishCheckIn(db, 1, second, DEC12);

		// The number reserves the rent once: 4,000,000 typed on Dec 12 (the update's balance) + pay
		// 300,000 on Dec 18 - rent 1,500,000 on Dec 25 = 2,800,000, nothing held from before.
		expect(await rentNumber(db, new Date('2026-12-20T12:00:00Z'))).toEqual({
			amount: 2800000,
			reserved: [{ date: '2026-12-25', amount: 1500000 }]
		});
		// Everything was paid: Dec 25 is only the rent.
		await toPayments(db, T2, 3500000);
		const last = await paymentsView(db, T2);
		expect(last.lines).toMatchObject([
			{ key: `${rent}|2026-12-25`, amount: '15,000.00', detail: null }
		]);
	});

	it('answered "not paid", the line stays and the balance is left alone', async () => {
		const { db, rent } = await withCarry();
		const held = carryLineKey({ itemId: String(rent), originalDate: NOV25 });
		const id = await toPayments(db, DEC10, 4250000);
		await savePayments(db, 1, id, DEC10, new Map([[held, 'missed']]));
		expect(await expectedOf(db)).toBe(4250000);
		await finishCheckIn(db, 1, id, DEC10);
		await toPayments(db, DEC12, 4250000);
		expect((await paymentsView(db, DEC12)).lines).toMatchObject([
			{ key: held, amount: '7,500.00' }
		]);
	});

	it('is not asked twice when its source payment is asked again in the same update', async () => {
		const { db } = await withCarry();
		await toPayments(db, DEC10, 4250000);
		const ctx = (await checkInContext(db, 1, DEC10))!;
		const keys = paymentLines(ctx).map((l) => l.key);
		expect(new Set(keys).size).toBe(keys.length);
	});
});

describe('TSK-d69f36 an old "did not go out" re-answered is a new answer', () => {
	it('is asked as before, then carries from now on', async () => {
		const { db, rent } = await household();
		// Before Phase 14: answered "did not go out" at an update on Dec 1.
		const [old] = await db
			.insert(checkIn)
			.values({
				ownerId: 1,
				startedAt: '2026-12-01T11:00:00.000Z',
				finishedAt: '2026-12-01T12:00:00.000Z',
				asOf: '2026-12-01'
			})
			.returning({ id: checkIn.id });
		await db.insert(paymentConfirmation).values({
			checkInId: old.id,
			itemId: rent,
			originalDate: NOV25,
			dueDate: NOV25,
			amountMinor: 1500000,
			status: 'missed'
		});
		await setBalance(db, 1, minor(5000000), d('2026-12-01'), new Date('2026-12-01T12:00:00Z'));

		const id = await toPayments(db, DEC10, 5000000);
		const view = await paymentsView(db, DEC10);
		expect(view.lines).toMatchObject([
			{ key: `${rent}|${NOV25}`, amount: '15,000.00', carried: true, held: false }
		]);
		await savePayments(db, 1, id, DEC10, new Map([[`${rent}|${NOV25}`, { part: minor(500000) }]]));
		expect(await expectedOf(db)).toBe(4500000);
		expect(
			(await db.select().from(paymentConfirmation)).filter((r) => r.checkInId === id)
		).toMatchObject([{ amountMinor: 1500000, status: 'missed', paidMinor: 500000, carries: true }]);
		await finishCheckIn(db, 1, id, DEC10);

		// Now an answer that carries: 10,000 goes on to Dec 25, and it is no longer an "old" line.
		expect(await listOutstanding(db, 1, await listItems(db, 1))).toEqual([]);
		await toPayments(db, T2, 4500000);
		expect((await paymentsView(db, T2)).lines).toMatchObject([
			{ key: `${rent}|2026-12-25`, amount: '25,000.00', carried: false }
		]);
	});
});

describe('TSK-068ff0 nothing changes under the person’s feet', () => {
	it('a part added after answering stops the finish and goes back to the payments', async () => {
		const { db, rent } = await household();
		await payEarlyPart(db, rent);
		await update(db, T1, 4250000, [[`${rent}|${NOV25}`, 'missed']]);
		const held = carryLineKey({ itemId: String(rent), originalDate: NOV25 });

		const id = await toPayments(db, DEC10, 4250000);
		await savePayments(db, 1, id, DEC10, new Map([[held, 'paid']]));
		expect(await expectedOf(db)).toBe(4250000 - 750000);

		// Another phone pays 2,500.00 of Dec 25 after the balance was read: it pays the unpaid 7,500 first.
		const later = new Date('2026-12-10T13:00:00Z');
		expect(
			(
				await addPaidPart(
					db,
					1,
					{
						itemId: rent,
						originalDate: d('2026-12-25'),
						amount: minor(250000),
						shownLeft: minor(2250000)
					},
					later
				)
			).ok
		).toBe(true);

		const result = await finishCheckIn(db, 1, id, new Date('2026-12-10T13:30:00Z'));
		expect(result).toMatchObject({ currentStep: 'payments', finishedAt: null });
		expect(await getBalance(db, 1)).toEqual({ amount: 4250000, asOf: '2026-12-01' });
		// The answers are cleared and the line shows what is owed now.
		const view = await paymentsView(db, later);
		expect(view.lines).toMatchObject([{ key: held, amount: '5,000.00', chosen: '' }]);
		expect(ANSWERS_CHANGED).toBe('Something changed since you answered. Check the payments again.');

		// Answered again, it finishes, with 5,000 paid.
		await savePayments(db, 1, id, new Date('2026-12-10T13:40:00Z'), new Map([[held, 'paid']]));
		expect(await expectedOf(db)).toBe(4250000 - 500000);
		const done = await finishCheckIn(db, 1, id, new Date('2026-12-10T13:45:00Z'));
		expect(done.finishedAt).not.toBeNull();
	});

	it('finishes as ever when nothing changed', async () => {
		const { db, rent } = await household();
		await payEarlyPart(db, rent);
		const id = await toPayments(db, T1, 4250000);
		await savePayments(db, 1, id, T1, new Map([[`${rent}|${NOV25}`, { part: minor(200000) }]]));
		expect((await finishCheckIn(db, 1, id, T1)).finishedAt).not.toBeNull();
	});
});

describe('TSK-068ff0 the done and history pages say what went on', () => {
	it('shows a part and what goes on to the next payment', async () => {
		const { db, rent } = await household();
		await payEarlyPart(db, rent);
		await update(db, T1, 4050000, [[`${rent}|${NOV25}`, { part: minor(200000) }]]);
		const done = (await presentDone(db, 1, T1))!;
		expect(done.carried).toHaveLength(1);
		expect(done.carried[0]).toMatch(
			/^Rent: paid 2,000\.00 of 7,500\.00; 5,500\.00 goes on to .*Dec 25 2026$/
		);
		const history = await presentHistory(db, 1, T1);
		expect(history[0].carried).toEqual([
			'Rent: paid 2,000.00 of 7,500.00; 5,500.00 went on to the next payment'
		]);
	});

	it('says an unpaid amount with no next payment stays owed', async () => {
		const { db, rent } = await household();
		await payEarlyPart(db, rent);
		// The bill ends on Nov 30: nothing follows the November payment.
		await setItemEnd(db, 1, rent, d('2026-11-30'));
		await update(db, T1, 4250000, [[`${rent}|${NOV25}`, 'missed']]);
		const done = (await presentDone(db, 1, T1))!;
		expect(done.carried).toEqual([
			'Rent: not paid; 7,500.00 stays owed until a payday update says it was paid'
		]);
		// And the next update still asks it, on a line of its own.
		await toPayments(db, T2, 4250000);
		const stays = (await paymentsView(db, T2)).lines;
		expect(stays).toMatchObject([{ held: true, amount: '7,500.00', goesOn: false }]);
	});
});

describe('TSK-068ff0 an unpaid line settled when it came down a chain of answers', () => {
	/**
	 * The last balance is Oct 2, so the Dec 1 update covers Oct 25 and Nov 25, both "not paid"
	 * (15,000 each): Nov 25 is due 15,000 + 15,000 unpaid, and 30,000 carries to Dec 25. The balance
	 * stays 5,000,000. A Dec 10 update (balance typed 2,000,000) answers the 30,000 line.
	 */
	async function twoMonthsUnpaid() {
		const { db, rent } = await household('2026-10-02', '2026-10-02T09:00:00Z');
		await update(db, T1, 5000000, [
			[`${rent}|2026-10-25`, 'missed'],
			[`${rent}|${NOV25}`, 'missed']
		]);
		return { db, rent, held: carryLineKey({ itemId: String(rent), originalDate: NOV25 }) };
	}
	it('"paid" pays both months: 30,000 leaves, and Dec 25 is only the rent', async () => {
		const { db, rent, held } = await twoMonthsUnpaid();
		await toPayments(db, DEC10, 2000000);
		expect((await paymentsView(db, DEC10)).lines).toMatchObject([
			{ key: held, amount: '30,000.00', held: true, chosen: '' }
		]);
		const open = (await getOpenCheckIn(db, 1))!.id;
		await savePayments(db, 1, open, DEC10, new Map([[held, 'paid']]));
		// 5,000,000 - 3,000,000 = 2,000,000.
		expect(await expectedOf(db)).toBe(2000000);
		// One row on the line, for all 30,000; the two answers it came from are left as they were.
		expect(await rowsOf(db, open)).toEqual([]);
		expect(await carryRowsOf(db, open)).toMatchObject([
			{ itemId: rent, sourceDate: NOV25, amountMinor: 3000000 }
		]);
		// Finishing does not loop: the answers still say what they said.
		expect((await finishCheckIn(db, 1, open, DEC10)).finishedAt).not.toBeNull();
		// Nothing is held: the number is the 2,000,000 typed, and Dec 25 asks its 15,000 alone.
		expect(await rentNumber(db, DEC12)).toEqual({ amount: 2000000, reserved: [] });
		await toPayments(db, T2, 2000000);
		expect((await paymentsView(db, T2)).lines).toMatchObject([
			{ key: `${rent}|2026-12-25`, amount: '15,000.00', detail: null }
		]);
	});

	it('"paid part", 20,000 of the 30,000: October is paid, November 5,000 of 15,000, 10,000 stays held', async () => {
		const { db, held } = await twoMonthsUnpaid();
		const id = await toPayments(db, DEC10, 2000000);
		await savePayments(db, 1, id, DEC10, new Map([[held, { part: minor(2000000) }]]));
		// 5,000,000 - 2,000,000 = 3,000,000.
		expect(await expectedOf(db)).toBe(3000000);
		expect(await rowsOf(db, id)).toEqual([]);
		expect(await carryRowsOf(db, id)).toMatchObject([{ sourceDate: NOV25, amountMinor: 2000000 }]);
		expect((await finishCheckIn(db, 1, id, DEC10)).finishedAt).not.toBeNull();
		// 10,000 is still unpaid: 2,000,000 typed, 1,000,000 held back.
		expect(await rentNumber(db, DEC12)).toEqual({
			amount: 1000000,
			reserved: [{ date: NOV25, amount: 1000000 }]
		});
		await toPayments(db, DEC12, 2000000);
		expect((await paymentsView(db, DEC12)).lines).toMatchObject([
			{ key: held, amount: '10,000.00', held: true }
		]);
	});

	it('"not paid" changes no amount and finishes; the 30,000 is asked again', async () => {
		const { db, held } = await twoMonthsUnpaid();
		const done = await answerHeld(db, DEC10, 5000000, held, 'missed');
		expect(done.expected).toBe(5000000);
		expect(done.finished.finishedAt).not.toBeNull();
		await toPayments(db, DEC12, 5000000);
		expect((await paymentsView(db, DEC12)).lines).toMatchObject([
			{ key: held, amount: '30,000.00' }
		]);
	});

	it('the Dec 1 notes follow the chain: October goes on to Dec 25, not to Nov 25', async () => {
		const { db } = await twoMonthsUnpaid();
		const notes = (await presentDone(db, 1, T1))!.carried;
		expect(notes).toHaveLength(2);
		expect(notes[0]).toBe('Rent: not paid; 15,000.00 goes on to Fri, Dec 25 2026');
		expect(notes[1]).toBe('Rent: not paid; 15,000.00 goes on to Fri, Dec 25 2026');
	});

	it('a part settled in steps says what was paid now, not the total again', async () => {
		const { db, held } = await twoMonthsUnpaid();
		// Dec 10: 5,000 of the 30,000 unpaid; 25,000 is left and goes on.
		await answerHeld(db, DEC10, 4500000, held, { part: minor(500000) });
		expect((await presentDone(db, 1, DEC10))!.carried).toEqual([
			'Rent: paid 5,000.00 of 30,000.00 that was unpaid; 25,000.00 goes on to Fri, Dec 25 2026'
		]);
		// Dec 12: 2,000 more of the 25,000 left: the note says 2,000 now, not 7,000 in all.
		await answerHeld(db, DEC12, 4300000, held, { part: minor(200000) });
		expect((await presentDone(db, 1, DEC12))!.carried).toEqual([
			'Rent: paid 2,000.00 of 25,000.00 that was unpaid; 23,000.00 goes on to Fri, Dec 25 2026'
		]);
	});
});

describe('TSK-068ff0 the carry is settled at the moment it first carried', () => {
	/**
	 * Nov 25 left 7,500 unpaid at Dec 1 (balance 4,250,000). On Dec 5 another phone paid 2,500 of
	 * Dec 25, which pays the carry first: 5,000 is held by Dec 10. The Dec 10 update types 4,000,000.
	 * Hand calculations, Dec 10 expected = 4,250,000 - paid now - 250,000 (the Dec 5 part left after Dec 1):
	 *   paid 5,000:  3,500,000, held 0; Dec 25 left 1,500,000;
	 *   not paid:    4,000,000, held 5,000; Dec 25 left 1,500,000 + 500,000 = 2,000,000;
	 *   paid 1,000:  3,900,000, held 4,000; Dec 25 left 1,500,000 + 400,000 = 1,900,000.
	 * The Dec 20 number is 4,000,000 + pay 300,000 (Dec 18) - what Dec 25 reserves.
	 */
	async function laterPart() {
		const { db, rent } = await household();
		await payEarlyPart(db, rent);
		await update(db, T1, 4250000, [[`${rent}|${NOV25}`, 'missed']]);
		const r = await addPaidPart(
			db,
			1,
			{
				itemId: rent,
				originalDate: d('2026-12-25'),
				amount: minor(250000),
				shownLeft: minor(2250000)
			},
			new Date('2026-12-05T10:00:00Z')
		);
		expect(r.ok).toBe(true);
		return { db, rent, held: carryLineKey({ itemId: String(rent), originalDate: NOV25 }) };
	}
	const DEC20 = new Date('2026-12-20T12:00:00Z');

	it('shows 5,000 held before the update', async () => {
		const { db } = await laterPart();
		await toPayments(db, DEC10, 4000000);
		expect((await paymentsView(db, DEC10)).lines).toMatchObject([
			{ amount: '5,000.00', held: true }
		]);
	});

	it('"paid" 5,000: Dec 25 asks and reserves 15,000, not 12,500', async () => {
		const { db, rent, held } = await laterPart();
		expect((await answerHeld(db, DEC10, 4000000, held, 'paid')).expected).toBe(3500000);
		expect(await rentNumber(db, DEC20)).toEqual({
			amount: 2800000,
			reserved: [{ date: '2026-12-25', amount: 1500000 }]
		});
		await toPayments(db, T2, 4000000);
		expect((await paymentsView(db, T2)).lines).toMatchObject([
			{ key: `${rent}|2026-12-25`, amount: '15,000.00' }
		]);
	});

	it('"not paid": the 5,000 stays 5,000 (not 7,500), Dec 25 reserves 20,000', async () => {
		const { db, held } = await laterPart();
		expect((await answerHeld(db, DEC10, 4000000, held, 'missed')).expected).toBe(4000000);
		expect(await rentNumber(db, DEC20)).toEqual({
			amount: 2300000,
			reserved: [{ date: '2026-12-25', amount: 2000000 }]
		});
		await toPayments(db, DEC12, 4000000);
		expect((await paymentsView(db, DEC12)).lines).toMatchObject([
			{ key: held, amount: '5,000.00' }
		]);
	});

	it('"paid part" 1,000: 4,000 stays held, Dec 25 reserves 19,000', async () => {
		const { db, held } = await laterPart();
		expect((await answerHeld(db, DEC10, 4000000, held, { part: minor(100000) })).expected).toBe(
			3900000
		);
		expect(await rentNumber(db, DEC20)).toEqual({
			amount: 2400000,
			reserved: [{ date: '2026-12-25', amount: 1900000 }]
		});
		await toPayments(db, DEC12, 4000000);
		expect((await paymentsView(db, DEC12)).lines).toMatchObject([
			{ key: held, amount: '4,000.00' }
		]);
	});

	it('the first time a payment carried is kept when it is answered again', async () => {
		const { db, rent } = await laterPart();
		const key = carryLineKey({ itemId: String(rent), originalDate: NOV25 });
		await answerHeld(db, DEC10, 4000000, key, { part: minor(100000) });
		const answers = await listCarryAnswers(db, 1, await listItems(db, 1));
		// Answered at Dec 1 first (not paid), re-answered Dec 10: the carry dates from Dec 1.
		expect(answers.find((a) => a.originalDate === NOV25)).toMatchObject({
			paid: 0,
			paidLater: 100000,
			answeredAt: '2026-12-01T12:00:00.000Z'
		});
	});
});

describe('TSK-068ff0 an unpaid line is settled in a row of its own, whatever the answers before it', () => {
	/**
	 * Rent 15,000 on the 25th. The last balance is Oct 2, so the Dec 1 update covers Oct 25 and Nov 25;
	 * the balance typed there is 5,000,000, and pay does not land in any update.
	 * Hand calculations (minor units, the typed balance minus what went out):
	 *   Dec 1: Oct 25 not paid, Nov 25 paid: 5,000,000 - 1,500,000 = 3,500,000; 15,000 is held.
	 *   Dec 5: 5,000 paid on Dec 25 goes to the held 15,000 first, so 10,000 is held on Dec 10.
	 *   Dec 10 expected = 5,000,000 - 500,000 (the Dec 5 part) - what this update paid:
	 *     not paid 4,500,000; paid (10,000) 3,500,000; part 4,000 4,100,000.
	 *   Dec 12 number = the 3,000,000 typed on Dec 10 - what is still held (pay lands on Dec 18):
	 *     10,000 held 2,000,000; none held 3,000,000; 6,000 held 2,400,000.
	 *   Dec 20 number = 3,000,000 + 300,000 (pay on Dec 18) - what Dec 25 reserves:
	 *     25,000 (its 15,000 and the 10,000 held) 800,000; 15,000 1,800,000; 21,000 1,200,000.
	 */
	const DEC5 = new Date('2026-12-05T10:00:00Z');
	const DEC20 = new Date('2026-12-20T12:00:00Z');

	/** Every line asked now, answered "paid" unless `choices` says otherwise. */
	async function answerAll(
		db: Db,
		now: Date,
		balance: number,
		choices: Record<string, PaymentChoice> = {}
	) {
		const id = await toPayments(db, now, balance);
		const keys = paymentLines((await checkInContext(db, 1, now))!).map((l) => l.key);
		await savePayments(
			db,
			1,
			id,
			now,
			new Map(keys.map((k) => [k, choices[k] ?? choices['*'] ?? 'paid']))
		);
		const expected = await expectedOf(db);
		const finished = await finishCheckIn(db, 1, id, now);
		return { id, keys, expected, finished };
	}

	async function p1(choice: PaymentChoice) {
		const { db, rent } = await household('2026-10-02', '2026-10-02T09:00:00Z');
		await answerAll(db, T1, 5000000, { [`${rent}|2026-10-25`]: 'missed' });
		const part = await addPaidPart(
			db,
			1,
			{
				itemId: rent,
				originalDate: d('2026-12-25'),
				amount: minor(500000),
				shownLeft: minor(3000000)
			},
			DEC5
		);
		expect(part.ok).toBe(true);
		const held = carryLineKey({ itemId: String(rent), originalDate: NOV25 });
		const it = await answerAll(db, DEC10, 3000000, { [held]: choice });
		return { db, rent, held, ...it };
	}

	it('P1 "not paid": 10,000 stays held, and Dec 25 reserves 25,000', async () => {
		const { db, expected, finished, id } = await p1('missed');
		expect(expected).toBe(4500000);
		expect(finished.finishedAt).not.toBeNull();
		expect((await carryRowsOf(db, id)).map((r) => r.amountMinor)).toEqual([0]);
		expect(await rentNumber(db, DEC12)).toEqual({
			amount: 2000000,
			reserved: [{ date: NOV25, amount: 1000000 }]
		});
		expect((await rentNumber(db, DEC20)).reserved).toEqual([
			{ date: '2026-12-25', amount: 2500000 }
		]);
	});

	it('P1 "paid": the held line clears, and Dec 25 reserves 15,000', async () => {
		const { db, expected, finished, id } = await p1('paid');
		expect(expected).toBe(3500000);
		expect(finished.finishedAt).not.toBeNull();
		expect((await carryRowsOf(db, id)).map((r) => r.amountMinor)).toEqual([1000000]);
		expect(await rentNumber(db, DEC12)).toEqual({ amount: 3000000, reserved: [] });
		expect(await rentNumber(db, DEC20)).toEqual({
			amount: 1800000,
			reserved: [{ date: '2026-12-25', amount: 1500000 }]
		});
	});

	it('P1 "paid part" 4,000: 6,000 stays held, and Dec 25 reserves 21,000', async () => {
		const { db, expected, finished } = await p1({ part: minor(400000) });
		expect(expected).toBe(4100000);
		expect(finished.finishedAt).not.toBeNull();
		expect(await rentNumber(db, DEC12)).toEqual({
			amount: 2400000,
			reserved: [{ date: NOV25, amount: 600000 }]
		});
		expect((await rentNumber(db, DEC20)).reserved).toEqual([
			{ date: '2026-12-25', amount: 2100000 }
		]);
	});

	it('P2 rent raised to 16,000 after Nov 25 was not paid: "paid" clears the 16,000 and finishes', async () => {
		const { db, rent } = await household();
		await answerAll(db, T1, 5000000, { [`${rent}|${NOV25}`]: 'missed' });
		const item = (await listItems(db, 1)).find((i) => i.id === String(rent))!;
		expect(await updateItem(db, 1, rent, { ...item, amount: minor(1600000) })).toMatchObject({
			ok: true
		});
		const held = carryLineKey({ itemId: String(rent), originalDate: NOV25 });
		const now = await answerAll(db, DEC10, 4000000);
		expect(now.keys).toEqual([held]);
		// 5,000,000 - 1,600,000 = 3,400,000; the 16,000 it is today was paid, so nothing is held.
		expect(now.expected).toBe(3400000);
		expect(now.finished.finishedAt).not.toBeNull();
		expect((await carryRowsOf(db, now.id)).map((r) => r.amountMinor)).toEqual([1600000]);
		expect(await rentNumber(db, DEC12)).toEqual({ amount: 4000000, reserved: [] });
	});

	it('P3 two held lines on one item: "paid" on one and "not paid" on the other settles only the one', async () => {
		const { db, rent } = await household('2026-10-02', '2026-10-02T09:00:00Z');
		// Nov 25 was paid early, on Nov 20; Oct 25 is not paid at Dec 1.
		await setPaidMark(db, 1, rent, d(NOV25), true, new Date('2026-11-20T10:00:00Z'));
		await answerAll(db, T1, 5000000, { [`${rent}|2026-10-25`]: 'missed' });
		const oct = carryLineKey({ itemId: String(rent), originalDate: '2026-10-25' });
		const dec = carryLineKey({ itemId: String(rent), originalDate: '2026-12-25' });
		// Dec 26: October is not paid again, and so is Dec 25. Nothing goes out: 5,000,000.
		const second = await answerAll(db, T2, 5000000, {
			[oct]: 'missed',
			[`${rent}|2026-12-25`]: 'missed'
		});
		expect(second.keys).toEqual([oct, `${rent}|2026-12-25`]);
		expect(second.expected).toBe(5000000);
		expect(second.finished.finishedAt).not.toBeNull();
		// Jan 10: two held lines of 15,000. October is paid, Dec 25 is not: 5,000,000 - 1,500,000.
		const third = await answerAll(db, new Date('2027-01-10T12:00:00Z'), 5000000, {
			[oct]: 'paid',
			[dec]: 'missed'
		});
		expect(third.keys).toEqual([oct, dec]);
		expect(third.expected).toBe(3500000);
		expect(third.finished.finishedAt).not.toBeNull();
		expect((await carryRowsOf(db, third.id)).map((r) => [r.sourceDate, r.amountMinor])).toEqual([
			['2026-10-25', 1500000],
			['2026-12-25', 0]
		]);
		// Only December is still held.
		await toPayments(db, new Date('2027-01-12T12:00:00Z'), 3500000);
		const view = await paymentsView(db, new Date('2027-01-12T12:00:00Z'));
		expect(view.lines.map((l) => [l.key, l.amount])).toEqual([[dec, '15,000.00']]);
	});

	it('P6 a line paid whole after part was paid on its payment: no note says it "goes on"', async () => {
		const { db, rent } = await household('2026-10-02', '2026-10-02T09:00:00Z');
		// Nov 1: Oct 25 not paid. Nov 28: Nov 25 asks 15,000 + 15,000 unpaid; 20,000 paid, 10,000 held.
		await answerAll(db, new Date('2026-11-01T12:00:00Z'), 5000000, {
			[`${rent}|2026-10-25`]: 'missed'
		});
		const part = await answerAll(db, new Date('2026-11-28T12:00:00Z'), 5000000, {
			[`${rent}|${NOV25}`]: { part: minor(2000000) }
		});
		expect(part.expected).toBe(3000000);
		const held = carryLineKey({ itemId: String(rent), originalDate: NOV25 });
		const last = await answerAll(db, DEC10, 5000000, { [held]: 'paid' });
		expect(last.keys).toEqual([held]);
		// 5,000,000 - 1,000,000 (the 10,000 that was held).
		expect(last.expected).toBe(4000000);
		expect((await carryRowsOf(db, last.id)).map((r) => r.amountMinor)).toEqual([1000000]);
		// Nothing is left unpaid, so there is nothing to say goes on.
		expect((await presentDone(db, 1, DEC10))!.carried).toEqual([]);
		expect((await presentHistory(db, 1, DEC10))[0].carried).toEqual([
			'Rent: paid 10,000.00 of what was unpaid'
		]);
		// 5,000,000 + 300,000 (pay on Dec 18) - 1,500,000 (Dec 25).
		expect(await rentNumber(db, DEC20)).toEqual({
			amount: 3800000,
			reserved: [{ date: '2026-12-25', amount: 1500000 }]
		});
	});

	it('chain: Oct not paid and Nov paid in one update; the held 15,000 answered "not paid" or "paid"', async () => {
		for (const choice of ['missed', 'paid'] as const) {
			const { db, rent } = await household('2026-10-02', '2026-10-02T09:00:00Z');
			await answerAll(db, T1, 5000000, { [`${rent}|2026-10-25`]: 'missed' });
			const held = carryLineKey({ itemId: String(rent), originalDate: NOV25 });
			const now = await answerAll(db, DEC10, 2000000, { [held]: choice });
			expect(now.finished.finishedAt).not.toBeNull();
			// "Not paid" changes nothing: 5,000,000. "Paid" takes the 15,000 off: 3,500,000.
			expect(now.expected).toBe(choice === 'missed' ? 5000000 : 3500000);
			// The Dec 12 number is the typed 2,000,000 less 15,000 still held, or all of it.
			expect(await rentNumber(db, DEC12)).toEqual(
				choice === 'missed'
					? { amount: 500000, reserved: [{ date: NOV25, amount: 1500000 }] }
					: { amount: 2000000, reserved: [] }
			);
		}
	});

	it('an answered payment moved into a later window is asked less what was paid on its held line', async () => {
		const { db, rent } = await household();
		await answerAll(db, T1, 5000000, { [`${rent}|${NOV25}`]: 'missed' });
		const held = carryLineKey({ itemId: String(rent), originalDate: NOV25 });
		// Dec 3: 5,000 of the 15,000 is paid on the held line. 5,000,000 - 500,000 = 4,500,000.
		const part = await answerAll(db, new Date('2026-12-03T12:00:00Z'), 5000000, {
			[held]: { part: minor(500000) }
		});
		expect(part.expected).toBe(4500000);
		// The owner moves Nov 25 to Dec 6: the Dec 10 update asks it again, at 15,000 - 5,000.
		expect(
			await setOverride(db, 1, rent, {
				action: 'change',
				originalDate: d(NOV25),
				date: d('2026-12-06')
			})
		).toEqual({ ok: true });
		const again = await answerAll(db, DEC10, 5000000);
		expect(again.keys).toEqual([`${rent}|${NOV25}`]);
		// "Paid" takes 10,000 off: 5,000,000 - 1,000,000 = 4,000,000, not 3,500,000.
		expect(again.expected).toBe(4000000);
		expect(again.finished.finishedAt).not.toBeNull();
		expect(await rentNumber(db, DEC20)).toEqual({
			amount: 3800000,
			reserved: [{ date: '2026-12-25', amount: 1500000 }]
		});
	});

	it('moved twice: not paid, then paid, then not paid dates the new carry from the last answer', async () => {
		const { db, rent } = await household();
		await answerAll(db, T1, 5000000, { [`${rent}|${NOV25}`]: 'missed' });
		const move = (date: string) =>
			setOverride(db, 1, rent, { action: 'change', originalDate: d(NOV25), date: d(date) });
		const answeredAt = async () =>
			(await listCarryAnswers(db, 1, await listItems(db, 1))).find((a) => a.originalDate === NOV25)
				?.answeredAt;
		expect(await answeredAt()).toBe('2026-12-01T12:00:00.000Z');
		// Moved to Dec 6 and paid on Dec 10: nothing is carried, so nothing is dated.
		await move('2026-12-06');
		await answerAll(db, DEC10, 5000000);
		expect(await answeredAt()).toBe('2026-12-10T12:00:00.000Z');
		// Moved to Dec 15 and not paid on Dec 20: a new carry, dated Dec 20, not Dec 1.
		await move('2026-12-15');
		await answerAll(db, new Date('2026-12-20T12:00:00Z'), 5000000, { '*': 'missed' });
		expect(await answeredAt()).toBe('2026-12-20T12:00:00.000Z');
	});
});

describe('TSK-068ff0 a balance for an earlier day re-opens updates already made', () => {
	/**
	 * Dec 1: Nov 25's rent (15,000) not paid. Dec 10: its unpaid line paid in full (a carry_payment of
	 * 1,500,000 on Dec 10). Then a balance of 5,000,000 is entered for an earlier day, and the Dec 12
	 * update runs from it; pay does not land. Hand calculation: the rent is settled, so nothing is
	 * asked; the 15,000 left on Dec 10, inside the window: expected 5,000,000 - 1,500,000 = 3,500,000.
	 */
	async function reopened(asOf: string) {
		const { db, rent } = await household();
		await update(db, T1, 4250000, [[`${rent}|${NOV25}`, 'missed']]);
		const held = carryLineKey({ itemId: String(rent), originalDate: NOV25 });
		await answerHeld(db, DEC10, 4000000, held, 'paid');
		await setBalance(db, 1, minor(5000000), d(asOf), new Date('2026-12-11T09:00:00Z'));
		await toPayments(db, DEC12, 3500000);
		return { db };
	}

	it('the later payment is known by the day of the update that paid it', async () => {
		const { db } = await reopened('2026-11-30');
		const answers = await listCarryAnswers(db, 1, await listItems(db, 1));
		expect(answers.find((a) => a.originalDate === NOV25)?.paidLaterOn).toEqual([
			{ on: '2026-12-10', amount: 1500000 }
		]);
	});

	it('a balance for Nov 30 (after the rent was due): nothing asked, the 15,000 comes off', async () => {
		const { db } = await reopened('2026-11-30');
		expect((await paymentsView(db, DEC12)).lines).toEqual([]);
		expect(await expectedOf(db)).toBe(3500000);
	});

	it('a balance for Nov 20 (before it was due): the rent is settled, not asked; the 15,000 comes off once', async () => {
		const { db } = await reopened('2026-11-20');
		expect((await paymentsView(db, DEC12)).lines).toEqual([]);
		expect(await expectedOf(db)).toBe(3500000);
	});
});
