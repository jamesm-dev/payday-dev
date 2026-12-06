/*
 * The check-in data layer on the fixture household, seeded (ids: pay 1, rent 2, phone 3, card 4,
 * internet 5, water 6, insurance 7, bnpl 8). The hand calculations are those of
 * domain/checkin.test.ts: the balance is 1,500.00 as of payday Fri 2026-10-02, and the check-in is
 * on payday Fri 2026-10-16 (time zone UTC).
 *   Pay scheduled in (Oct 2, Oct 16]: 185000. Payments in it: phone Oct 15, 4500.
 */
import { describe, expect, it } from 'vitest';
import { parseCalDate as d } from '#lib/domain/dates.ts';
import { minor } from '#lib/domain/money.ts';
import { freshDb } from '#lib/server/db/testing.ts';
import { carryPayment, checkIn, owner, paymentConfirmation } from '#lib/server/db/schema.ts';
import {
	CheckInError,
	acknowledgeSpending,
	discardCheckIn,
	finishCheckIn,
	getLatestFinished,
	getOpenCheckIn,
	goBack,
	listFinished,
	listOutstanding,
	paymentLines,
	checkInContext,
	saveBalanceStep,
	savePay,
	savePayments,
	scheduledPay,
	startCheckIn
} from './checkin.ts';
import { computeSafe } from './home.ts';
import { presentCheckIn, presentDone, presentHistory } from './checkinView.ts';
import { seedHousehold } from './seed.ts';
import { getBalance, listCarryAnswers, listItems, setBalance, updateItem } from './store.ts';

const T0 = new Date('2026-10-16T12:00:00Z');
const T0_END = new Date('2026-10-16T12:04:12Z');
const T1 = new Date('2026-10-30T12:00:00Z');

async function household() {
	const db = await freshDb();
	await db.insert(owner).values({ id: 1 });
	await seedHousehold(db, { production: false, now: T0, loans: false });
	await setBalance(db, 1, minor(150000), d('2026-10-02'));
	return db;
}

/** The whole of the first check-in: pay landed, balance 3,000.00, the phone bill missed. */
async function firstCheckIn(
	db: Awaited<ReturnType<typeof household>>,
	phone: 'paid' | 'missed' = 'missed'
) {
	const row = await startCheckIn(db, 1, T0);
	await savePay(db, 1, row.id, { landed: true, amount: minor(185000) });
	await saveBalanceStep(db, 1, row.id, T0, minor(300000));
	await acknowledgeSpending(db, 1, row.id);
	await savePayments(db, 1, row.id, T0, new Map([['3|2026-10-15', phone]]));
	return finishCheckIn(db, 1, row.id, T0_END);
}

describe('TSK-47ADF0 a check-in asks about the pay, then the balance, and survives a drop', () => {
	it('starts at the pay step, prefilled with the pay scheduled since the last balance', async () => {
		const db = await household();
		const row = await startCheckIn(db, 1, T0);
		expect(row.currentStep).toBe('pay');
		expect(row.asOf).toBe('2026-10-16');
		const ctx = (await checkInContext(db, 1, T0))!;
		expect(scheduledPay(ctx).total).toBe(185000);
		const view = await presentCheckIn(db, 1, T0);
		expect(view).toMatchObject({
			step: 'pay',
			stepNumber: 1,
			scheduled: '$1,850.00',
			amount: '1,850.00',
			landed: 'yes'
		});
	});

	it('starting twice returns the check-in under way, not a second one', async () => {
		const db = await household();
		const a = await startCheckIn(db, 1, T0);
		const b = await startCheckIn(db, 1, T0);
		expect(b.id).toBe(a.id);
		expect(await db.select().from(checkIn)).toHaveLength(1);
	});

	it('saves each step as it goes, so a new session resumes at the step it reached', async () => {
		const db = await household();
		const row = await startCheckIn(db, 1, T0);
		await savePay(db, 1, row.id, { landed: true, amount: minor(185000) });
		// A dropped connection: nothing in memory, only the database.
		expect(await getOpenCheckIn(db, 1)).toMatchObject({
			currentStep: 'balance',
			payLanded: true,
			payAmountMinor: 185000
		});
		expect(await presentCheckIn(db, 1, T0)).toMatchObject({ step: 'balance', stepNumber: 2 });
	});

	it('pay that did not land is saved as none', async () => {
		const db = await household();
		const row = await startCheckIn(db, 1, T0);
		await savePay(db, 1, row.id, { landed: false, amount: null });
		expect(await getOpenCheckIn(db, 1)).toMatchObject({ payLanded: false, payAmountMinor: null });
	});

	it('refuses a step posted out of turn, and a check-in that is not open', async () => {
		const db = await household();
		const row = await startCheckIn(db, 1, T0);
		await expect(saveBalanceStep(db, 1, row.id, T0, minor(1))).rejects.toThrow(CheckInError);
		await expect(finishCheckIn(db, 1, row.id, T0)).rejects.toThrow(CheckInError);
		await expect(savePay(db, 1, 999, { landed: false, amount: null })).rejects.toThrow(
			CheckInError
		);
	});

	it('can go back a step to change an answer, and throw a check-in away', async () => {
		const db = await household();
		const row = await startCheckIn(db, 1, T0);
		await savePay(db, 1, row.id, { landed: false, amount: null });
		await goBack(db, 1, row.id);
		expect((await getOpenCheckIn(db, 1))?.currentStep).toBe('pay');
		await discardCheckIn(db, 1, row.id);
		expect(await getOpenCheckIn(db, 1)).toBeNull();
	});
});

describe('TSK-8A4CF1 the expected balance and the spending since the last check-in', () => {
	it('expected = 150000 + 185000 - 4500 = 330500; spent = 330500 - 300000 = 30500', async () => {
		const db = await household();
		const row = await startCheckIn(db, 1, T0);
		await savePay(db, 1, row.id, { landed: true, amount: minor(185000) });
		await saveBalanceStep(db, 1, row.id, T0, minor(300000));
		expect(await getOpenCheckIn(db, 1)).toMatchObject({
			currentStep: 'spending',
			balanceMinor: 300000,
			expectedMinor: 330500,
			spentMinor: 30500
		});
		const view = await presentCheckIn(db, 1, T0);
		expect(view).toMatchObject({
			step: 'spending',
			expected: '$3,305.00',
			actual: '$3,000.00',
			spending: { headline: 'You spent $305.00', negative: false }
		});
	});

	it('spending can be negative: a balance of 3,400.00 is 94.00 more than expected', async () => {
		const db = await household();
		const row = await startCheckIn(db, 1, T0);
		await savePay(db, 1, row.id, { landed: true, amount: minor(185000) });
		await saveBalanceStep(db, 1, row.id, T0, minor(340000));
		expect((await getOpenCheckIn(db, 1))?.spentMinor).toBe(-9500);
		expect(await presentCheckIn(db, 1, T0)).toMatchObject({
			spending: { headline: 'You have $95.00 more than expected', negative: true }
		});
	});

	it('a pay that did not land is not expected: 150000 - 4500 = 145500', async () => {
		const db = await household();
		const row = await startCheckIn(db, 1, T0);
		await savePay(db, 1, row.id, { landed: false, amount: null });
		await saveBalanceStep(db, 1, row.id, T0, minor(145500));
		expect(await getOpenCheckIn(db, 1)).toMatchObject({ expectedMinor: 145500, spentMinor: 0 });
		expect(await presentCheckIn(db, 1, T0)).toMatchObject({
			spending: { headline: 'You spent nothing' }
		});
	});
});

describe('TSK-6553DA a missed payment stays reserved and reappears until confirmed', () => {
	it('lists the payments due since the balance, and settles the numbers on the answers', async () => {
		const db = await household();
		const row = await startCheckIn(db, 1, T0);
		await savePay(db, 1, row.id, { landed: true, amount: minor(185000) });
		await saveBalanceStep(db, 1, row.id, T0, minor(300000));
		await acknowledgeSpending(db, 1, row.id);
		expect(paymentLines((await checkInContext(db, 1, T0))!).map((l) => [l.key, l.carried])).toEqual(
			[['3|2026-10-15', false]]
		);
		await savePayments(db, 1, row.id, T0, new Map([['3|2026-10-15', 'missed']]));
		// Missed: still in the account, so expected = 150000 + 185000 = 335000 and spent = 35000.
		expect(await getOpenCheckIn(db, 1)).toMatchObject({
			currentStep: 'finish',
			expectedMinor: 335000,
			spentMinor: 35000
		});
	});

	it('refuses an answer missing for any listed payment', async () => {
		const db = await household();
		const row = await startCheckIn(db, 1, T0);
		await savePay(db, 1, row.id, { landed: true, amount: minor(185000) });
		await saveBalanceStep(db, 1, row.id, T0, minor(300000));
		await acknowledgeSpending(db, 1, row.id);
		await expect(savePayments(db, 1, row.id, T0, new Map())).rejects.toThrow('needs an answer');
	});

	it('after finishing, the missed payment is owed and the number holds it back: 275060', async () => {
		const db = await household();
		await firstCheckIn(db);
		// An answer given from Phase 14 on carries: the engine reads it (TSK-d69f36), not `outstanding`.
		expect(await listOutstanding(db, 1, await listItems(db, 1))).toEqual([]);
		const answers = await listCarryAnswers(db, 1, await listItems(db, 1));
		expect(answers.map((a) => [a.itemId, a.originalDate, a.asked, a.paid])).toEqual([
			['3', '2026-10-15', 4500, 0]
		]);
		// 300000 - 10286 - 4154 held - 6000 card - 4500 owed, as in domain/checkin.test.ts.
		const computed = await computeSafe(db, 1, T0);
		expect(computed.state === 'ready' && computed.result.amount).toBe(275060);
	});

	it('a paid payment is not outstanding, and the number is 279560', async () => {
		const db = await household();
		await firstCheckIn(db, 'paid');
		expect(await listOutstanding(db, 1, await listItems(db, 1))).toEqual([]);
		const computed = await computeSafe(db, 1, T0);
		expect(computed.state === 'ready' && computed.result.amount).toBe(279560);
	});

	it('reappears at the next check-in whatever its date, and leaves once confirmed paid', async () => {
		const db = await household();
		await firstCheckIn(db);
		// Oct 30: the window (Oct 16, Oct 30] holds the card minimum (Oct 28); the phone bill (Oct 15)
		// is not in it, yet it is listed first, marked as missed before.
		const second = await startCheckIn(db, 1, T1);
		await savePay(db, 1, second.id, { landed: true, amount: minor(185000) });
		await saveBalanceStep(db, 1, second.id, T1, minor(470000));
		await acknowledgeSpending(db, 1, second.id);
		// The unpaid phone bill is a line of its own, answered through the payment it came from.
		const lines = paymentLines((await checkInContext(db, 1, T1))!);
		expect(lines.map((l) => [l.occurrence.name, l.key])).toEqual([
			['Phone', 'carry:3|2026-10-15'],
			['Credit card minimum', '4|2026-10-28']
		]);
		// Expected for now: 300000 + 185000 - 6000 (card; the owed phone bill is not assumed paid).
		expect((await getOpenCheckIn(db, 1))?.expectedMinor).toBe(479000);

		// Confirm the phone bill (now paid) and the card. Expected = 300000 + 185000 - 4500 - 6000.
		await savePayments(
			db,
			1,
			second.id,
			T1,
			new Map([
				['carry:3|2026-10-15', 'paid'],
				['4|2026-10-28', 'paid']
			])
		);
		expect(await getOpenCheckIn(db, 1)).toMatchObject({ expectedMinor: 474500, spentMinor: 4500 });
		// Until the check-in is finished, the earlier answer still stands.
		const items = await listItems(db, 1);
		expect((await listCarryAnswers(db, 1, items)).map((a) => a.paid)).toEqual([0]);
		await finishCheckIn(db, 1, second.id, T1);
		// The held phone bill is settled in its own row; the answer it came from is not rewritten.
		expect(
			(await listCarryAnswers(db, 1, items)).map((a) => [a.itemId, a.paid, a.paidLater ?? 0])
		).toEqual([
			['3', 0, 4500],
			['4', 6000, 0]
		]);
	});

	it('a payment marked missed twice stays outstanding once, not twice', async () => {
		const db = await household();
		await firstCheckIn(db);
		const second = await startCheckIn(db, 1, T1);
		await savePay(db, 1, second.id, { landed: false, amount: null });
		await saveBalanceStep(db, 1, second.id, T1, minor(300000));
		await acknowledgeSpending(db, 1, second.id);
		await savePayments(
			db,
			1,
			second.id,
			T1,
			new Map([
				['carry:3|2026-10-15', 'missed'],
				['4|2026-10-28', 'paid']
			])
		);
		await finishCheckIn(db, 1, second.id, T1);
		// One answer for the phone bill, the latest, still owing all of it.
		const answers = await listCarryAnswers(db, 1, await listItems(db, 1));
		expect(answers.filter((a) => a.itemId === '3').map((a) => [a.asked, a.paid])).toEqual([
			[4500, 0]
		]);
		// The first answer and the card; the held phone bill left a row of its own in carry_payment.
		expect(await db.select().from(paymentConfirmation)).toHaveLength(2);
		expect((await db.select().from(carryPayment)).map((r) => [r.itemId, r.amountMinor])).toEqual([
			[3, 0]
		]);
	});
});

describe('TSK-7DCF09 finishing saves the balance as of today and ends on the plan', () => {
	it('sets the account balance to the check-in balance, dated today', async () => {
		const db = await household();
		await firstCheckIn(db);
		expect(await getBalance(db, 1)).toEqual({ amount: 300000, asOf: '2026-10-16' });
	});

	it('ends on what comes before the next payday, the new number and the first paycheck', async () => {
		const db = await household();
		await firstCheckIn(db);
		const done = (await presentDone(db, 1, T0))!;
		// Oct 17 to the next payday, Oct 30: card Oct 28 (6000) and the Oct 30 pay.
		expect(done.upcoming.map((l) => [l.name, l.incoming])).toEqual([
			['Credit card minimum', false],
			['Pay', true]
		]);
		expect(done.upcomingOut).toBe('$60.00');
		// Answered after Phase 14, so it is a carried amount, not an old "still to pay" line.
		expect(done.owed).toEqual([]);
		expect(done.carried).toEqual(['Phone: not paid; $45.00 goes on to Sun, Nov 15 2026']);
		expect(done.home).toMatchObject({ state: 'ready', amount: '$2,750.60' });
		// Today is a payday, so the first paycheck is today's: it covers (Oct 16, Oct 30].
		expect(done.first).toMatchObject({ iso: '2026-10-16', isToday: true, left: '$1,752.09' });
	});

	it('TSK-C2A0C8 counts to the next payday, not 14 days, for a monthly owner', async () => {
		const db = await household();
		// Pay once a month on the 25th: from Oct 16 the next payday is Oct 25, nine days away.
		const [pay] = await listItems(db, 1);
		await updateItem(db, 1, Number(pay.id), {
			kind: 'income',
			name: pay.name,
			amount: pay.amount,
			rule: { kind: 'monthly', day: 25 },
			startsOn: d('2026-09-25')
		});
		await firstCheckIn(db);
		const done = (await presentDone(db, 1, T0))!;
		// The card payment on Oct 28 is after the Oct 25 payday, and so is outside the window.
		expect(done.upcoming.map((l) => [l.name, l.incoming])).toEqual([['Pay', true]]);
		expect(done.upcomingOut).toBe('$0.00');
	});

	it('cannot be finished before every step is done', async () => {
		const db = await household();
		const row = await startCheckIn(db, 1, T0);
		await savePay(db, 1, row.id, { landed: true, amount: minor(185000) });
		await expect(finishCheckIn(db, 1, row.id, T0)).rejects.toThrow(CheckInError);
		expect(await getBalance(db, 1)).toEqual({ amount: 150000, asOf: '2026-10-02' });
	});
});

describe('TSK-52A3DB each check-in is saved with its date, numbers and duration', () => {
	it('records the duration in seconds from start to finish: 4 minutes 12 seconds = 252', async () => {
		const db = await household();
		const row = await firstCheckIn(db);
		expect(row).toMatchObject({
			durationSeconds: 252,
			finishedAt: '2026-10-16T12:04:12.000Z',
			asOf: '2026-10-16',
			currentStep: 'done',
			balanceMinor: 300000,
			expectedMinor: 335000,
			spentMinor: 35000,
			payLanded: true,
			payAmountMinor: 185000
		});
	});

	it('lists past check-ins newest first, in words', async () => {
		const db = await household();
		await firstCheckIn(db);
		const second = await startCheckIn(db, 1, T1);
		await savePay(db, 1, second.id, { landed: false, amount: null });
		await saveBalanceStep(db, 1, second.id, T1, minor(300000));
		await acknowledgeSpending(db, 1, second.id);
		await savePayments(
			db,
			1,
			second.id,
			T1,
			new Map([
				['carry:3|2026-10-15', 'paid'],
				['4|2026-10-28', 'paid']
			])
		);
		await finishCheckIn(db, 1, second.id, new Date('2026-10-30T12:00:45Z'));

		expect((await listFinished(db, 1)).map((r) => r.id)).toEqual([second.id, second.id - 1]);
		expect((await getLatestFinished(db, 1))?.id).toBe(second.id);
		const rows = await presentHistory(db, 1, T1);
		expect(rows).toHaveLength(2);
		expect(rows[0]).toMatchObject({
			date: 'Fri, Oct 30 2026',
			pay: 'No pay received',
			duration: '45 seconds'
		});
		expect(rows[1]).toMatchObject({
			date: 'Fri, Oct 16 2026',
			pay: '$1,850.00',
			balance: '$3,000.00',
			duration: '4 minutes 12 seconds'
		});
	});

	it('an unfinished check-in is not in the history', async () => {
		const db = await household();
		await startCheckIn(db, 1, T0);
		expect(await presentHistory(db, 1, T0)).toEqual([]);
	});
});
