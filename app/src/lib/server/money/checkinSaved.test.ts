/*
 * TSK-373283 the payday update counts money put into goals as moved to savings, not spending
 * (ADR-0032). On the fixture household of checkinLogged.test.ts: balance 1,500.00 as of Fri
 * 2026-10-02, the update on Fri 2026-10-30, and 5,095.00 expected in the account once every payment
 * went out (1,500.00 + 3,700.00 pay - 105.00 of payments).
 *
 * 300.00 put into a goal on Oct 20 and moved out to savings, and 150.00 logged as spent, leave
 * 5,095.00 - 300.00 - 150.00 = 4,645.00 in the account. What left it is 450.00; what was spent is
 * 450.00 - 300.00 = 150.00, which is exactly what was logged.
 */
import { describe, expect, it } from 'vitest';
import { parseCalDate as d } from '#lib/domain/dates.ts';
import { minor } from '#lib/domain/money.ts';
import { freshDb } from '#lib/server/db/testing.ts';
import { goal, goalEntry, owner } from '#lib/server/db/schema.ts';
import {
	acknowledgeSpending,
	finishCheckIn,
	getLatestFinished,
	saveBalanceStep,
	savePay,
	savePayments,
	startCheckIn
} from './checkin.ts';
import { presentCheckIn, presentDone, presentHistory } from './checkinView.ts';
import { addExpense } from './expenses.ts';
import { countingDeposits } from './goalDeposits.ts';
import { seedHousehold } from './seed.ts';
import { setBalance } from './store.ts';

const T1 = new Date('2026-10-30T12:00:00Z');
const T1_END = new Date('2026-10-30T12:03:00Z');
const EXPECTED = 509500;

async function household() {
	const db = await freshDb();
	await db.insert(owner).values({ id: 1 });
	await seedHousehold(db, { production: false, now: T1, loans: false });
	await setBalance(db, 1, minor(150000), d('2026-10-02'), new Date('2026-10-02T12:00:00Z'));
	const [aim] = await db
		.insert(goal)
		.values({ ownerId: 1, name: 'Kayak', targetMinor: 100000 })
		.returning();
	await db.insert(goalEntry).values({
		ownerId: 1,
		goalId: aim!.id,
		kind: 'deposit',
		amountMinor: 30000,
		onDay: '2026-10-20',
		loggedAt: '2026-10-20T15:00:00.000Z'
	});
	await addExpense(
		db,
		1,
		{ amount: minor(15000), note: 'Groceries', spentOn: d('2026-10-21') },
		new Date('2026-10-21T15:00:00Z')
	);
	return db;
}

describe('TSK-373283 money put into goals is moved to savings, not spent', () => {
	it('takes it out of what was spent, says where it went, and saves it with the update', async () => {
		const db = await household();
		const row = await startCheckIn(db, 1, T1);
		await savePay(db, 1, row.id, { landed: true, amount: minor(370000) });
		await saveBalanceStep(db, 1, row.id, T1, minor(EXPECTED - 30000 - 15000));

		expect(await presentCheckIn(db, 1, T1)).toMatchObject({
			step: 'spending',
			spending: { headline: 'You spent $150.00' },
			saved: '$300.00',
			comparison: { logged: '$150.00', spent: '$150.00', notLogged: null }
		});

		await acknowledgeSpending(db, 1, row.id);
		await savePayments(
			db,
			1,
			row.id,
			T1,
			new Map([
				['3|2026-10-15', 'paid' as const],
				['4|2026-10-28', 'paid' as const]
			])
		);
		expect(await presentCheckIn(db, 1, T1)).toMatchObject({
			step: 'finish',
			spending: { headline: 'You spent $150.00' },
			saved: '$300.00',
			comparison: { spent: '$150.00', notLogged: null }
		});

		await finishCheckIn(db, 1, row.id, T1_END);
		expect(await getLatestFinished(db, 1)).toMatchObject({
			savedMinor: 30000,
			spentMinor: 15000,
			loggedMinor: 15000
		});
		expect((await presentDone(db, 1, T1_END))?.saved).toBe('$300.00');
		expect((await presentHistory(db, 1, T1_END))[0]).toMatchObject({
			saved: '$300.00',
			spending: { headline: 'You spent $150.00' }
		});
		// The new balance no longer holds the money, so the deposit stops lowering the number.
		expect((await countingDeposits(db, 1)).total).toBe(0);
	});

	it('with nothing put into goals, nothing is said and nothing is saved', async () => {
		const db = await household();
		await db.delete(goalEntry);
		const row = await startCheckIn(db, 1, T1);
		await savePay(db, 1, row.id, { landed: true, amount: minor(370000) });
		await saveBalanceStep(db, 1, row.id, T1, minor(EXPECTED - 15000));
		expect(await presentCheckIn(db, 1, T1)).toMatchObject({
			spending: { headline: 'You spent $150.00' },
			saved: null
		});
		expect((await getLatestFinished(db, 1))?.savedMinor ?? null).toBeNull();
	});
});
