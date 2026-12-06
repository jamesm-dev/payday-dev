/*
 * A loan payment with a part paid early, and answered at the payday update (ADR-0034, TSK-068ff0),
 * on the fixture household (ids: pay 1, rent 2, phone 3, card 4, ...). The phone plan is 300.00 at
 * 0%, 100.00 on the 20th of each month, its balance as of Fri 2026-10-02; the update is on Fri Oct 30
 * and the Oct 20 payment is the one in it. With no interest the balance is plain arithmetic:
 *   Paid in full: 300.00 - 100.00 = 200.00.
 *   A part of 40.00 paid early on Oct 10: the update asks the 60.00 left. Answered paid: 40.00 + 60.00
 *     leave, 200.00 (not 160.00: the schedule amount is never taken off again). Not paid: 300.00 -
 *     40.00 = 260.00. Paid part, 25.00: 300.00 - 40.00 - 25.00 = 235.00.
 *   Two parts, 40.00 and 60.00, pay it all early: nothing is asked and 200.00 is expected, not 100.00.
 *   Answered "not paid" on Oct 30, the 100.00 waits on Nov 20; on Nov 10 it is asked on its own line,
 *     and paid then, 300.00 - 100.00 = 200.00; paid part 30.00 leaves 270.00.
 */
import { describe, expect, it } from 'vitest';
import { parseCalDate as d } from '#lib/domain/dates.ts';
import { minor } from '#lib/domain/money.ts';
import { freshDb } from '#lib/server/db/testing.ts';
import { owner } from '#lib/server/db/schema.ts';
import {
	acknowledgeSpending,
	checkInContext,
	discardCheckIn,
	finishCheckIn,
	loanLines,
	paymentLines,
	saveBalanceStep,
	saveLoans,
	savePay,
	savePayments,
	startCheckIn
} from './checkin.ts';
import { carryLineKey, type PaymentChoice } from './checkinForm.ts';
import { createLoan } from './loans.ts';
import { seedHousehold } from './seed.ts';
import { addItem, addPaidPart, setBalance, setPaidMark } from './store.ts';

const T1 = new Date('2026-10-30T12:00:00Z');
const NOV10 = new Date('2026-11-10T12:00:00Z');
const OCT2 = d('2026-10-02');
const DUE = '2026-10-20';

async function household() {
	const db = await freshDb();
	await db.insert(owner).values({ id: 1 });
	await seedHousehold(db, { production: false, now: T1, loans: false });
	await setBalance(db, 1, minor(150000), OCT2, new Date('2026-10-02T12:00:00Z'));
	const item = await addItem(db, 1, {
		kind: 'loan-payment',
		name: 'Phone plan',
		amount: minor(10000),
		rule: { kind: 'monthly', day: 20 },
		startsOn: d('2026-10-01')
	});
	await createLoan(
		db,
		1,
		{
			type: 'instalment',
			name: 'Phone plan',
			lender: null,
			balance: minor(30000),
			rateBp: 0,
			scheduleItemId: Number(item.id),
			minPctBp: null,
			minFloor: null
		},
		OCT2
	);
	return { db, plan: Number(item.id) };
}
type Db = Awaited<ReturnType<typeof household>>['db'];

const partEarly = (db: Db, plan: number, amount: number, shownLeft: number, at: string) =>
	addPaidPart(
		db,
		1,
		{ itemId: plan, originalDate: d(DUE), amount: minor(amount), shownLeft: minor(shownLeft) },
		new Date(at)
	);

/** Every payment of the update answered paid, except the ones in `choices`. Returns the loan's expected balance. */
async function expectedAfter(
	db: Db,
	now: Date,
	choices: Record<string, PaymentChoice> = {}
): Promise<number> {
	const row = await startCheckIn(db, 1, now);
	await savePay(db, 1, row.id, { landed: false, amount: null });
	await saveBalanceStep(db, 1, row.id, now, minor(100000));
	await acknowledgeSpending(db, 1, row.id);
	const ctx = (await checkInContext(db, 1, now))!;
	const answers = new Map<string, PaymentChoice>(
		paymentLines(ctx).map((l) => [l.key, choices[l.key] ?? 'paid'])
	);
	await savePayments(db, 1, row.id, now, answers);
	return (await loanLines(db, 1, (await checkInContext(db, 1, now))!, row.id))[0].expected;
}

describe('TSK-068ff0 a loan payment with a part, at the payday update', () => {
	it('is 200.00 when paid in full', async () => {
		const { db } = await household();
		expect(await expectedAfter(db, T1)).toBe(20000);
	});

	it('takes off the part on its own day and the rest asked, never the schedule amount again', async () => {
		const { db, plan } = await household();
		expect((await partEarly(db, plan, 4000, 10000, '2026-10-10T09:00:00Z')).ok).toBe(true);
		const row = await startCheckIn(db, 1, T1);
		await savePay(db, 1, row.id, { landed: false, amount: null });
		await saveBalanceStep(db, 1, row.id, T1, minor(100000));
		await acknowledgeSpending(db, 1, row.id);
		const line = paymentLines((await checkInContext(db, 1, T1))!).find(
			(l) => l.key === `${plan}|${DUE}`
		);
		expect(line?.occurrence.amount).toBe(6000);
		// Thrown away so the next update starts clean.
		await discardCheckIn(db, 1, row.id);
		expect(await expectedAfter(db, T1)).toBe(20000);
	});

	it('answered "not paid", only the part is off: 260.00', async () => {
		const { db, plan } = await household();
		await partEarly(db, plan, 4000, 10000, '2026-10-10T09:00:00Z');
		expect(await expectedAfter(db, T1, { [`${plan}|${DUE}`]: 'missed' })).toBe(26000);
	});

	it('answered paid part, 25.00 of the 60.00 left: 235.00', async () => {
		const { db, plan } = await household();
		await partEarly(db, plan, 4000, 10000, '2026-10-10T09:00:00Z');
		expect(await expectedAfter(db, T1, { [`${plan}|${DUE}`]: { part: minor(2500) } })).toBe(23500);
	});

	it('two parts that pay it all early leave nothing to ask and nothing to take off twice: 200.00', async () => {
		const { db, plan } = await household();
		await partEarly(db, plan, 4000, 10000, '2026-10-10T09:00:00Z');
		await partEarly(db, plan, 6000, 6000, '2026-10-12T09:00:00Z');
		const ctx = (await checkInContext(db, 1, T1))!;
		expect(paymentLines(ctx).some((l) => l.key === `${plan}|${DUE}`)).toBe(false);
		expect(await expectedAfter(db, T1)).toBe(20000);
	});
});

describe('TSK-068ff0 an unpaid loan payment paid at a later update', () => {
	/** Update 1: the Oct 20 payment "not paid", the loan confirmed at 300.00. */
	async function unpaidFirst() {
		const { db, plan } = await household();
		const row = await startCheckIn(db, 1, T1);
		await savePay(db, 1, row.id, { landed: false, amount: null });
		await saveBalanceStep(db, 1, row.id, T1, minor(100000));
		await acknowledgeSpending(db, 1, row.id);
		const ctx = (await checkInContext(db, 1, T1))!;
		await savePayments(
			db,
			1,
			row.id,
			T1,
			new Map<string, PaymentChoice>(
				paymentLines(ctx).map((l) => [l.key, l.key === `${plan}|${DUE}` ? 'missed' : 'paid'])
			)
		);
		await saveLoans(db, 1, row.id, T1, new Map([[1, minor(30000)]]));
		await finishCheckIn(db, 1, row.id, T1);
		return { db, plan, held: carryLineKey({ itemId: String(plan), originalDate: DUE }) };
	}

	it('takes the whole of it off when it is paid: 200.00', async () => {
		const { db, held } = await unpaidFirst();
		expect(await expectedAfter(db, NOV10, { [held]: 'paid' })).toBe(20000);
	});

	it('takes only the part off when part is paid: 270.00', async () => {
		const { db, held } = await unpaidFirst();
		expect(await expectedAfter(db, NOV10, { [held]: { part: minor(3000) } })).toBe(27000);
	});

	it('takes nothing off when it is still not paid: 300.00', async () => {
		const { db, held } = await unpaidFirst();
		expect(await expectedAfter(db, NOV10, { [held]: 'missed' })).toBe(30000);
	});

	it('a whole early mark on the next payment pays what carried too: 300.00 - 200.00 = 100.00', async () => {
		const { db, plan } = await unpaidFirst();
		// Nov 20 is due 100.00 + the 100.00 unpaid from Oct 20; marked paid early on Nov 15 it pays 200.00.
		await setPaidMark(db, 1, plan, d('2026-11-20'), true, new Date('2026-11-15T09:00:00Z'));
		expect(await expectedAfter(db, new Date('2026-11-30T12:00:00Z'))).toBe(10000);
	});
});
