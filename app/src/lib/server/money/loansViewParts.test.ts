/*
 * The loans page with a part paid early (ADR-0034, TSK-817dfa and TSK-068ff0), on the fixture
 * household. A phone plan of 300.00 at 12% a year, 100.00 on the 20th of each month, its balance as of
 * Fri 2026-10-02. A month's interest is the balance / 100, rounded to a whole unit of 0.01.
 *
 * With no part, in minor units: Oct 20: 30000 + 300 - 10000 = 20300. Nov 20: 20300 + 203 - 10000 =
 * 10503. Dec 20: 10503 + 105 - 10000 = 608. Jan 20: 608 + 6 = 614 -> 0. Interest 300 + 203 + 105 + 6 =
 * 614: "Paid off by Jan 20, 2027, with 6.14 of interest".
 *
 * With a part of 40.00 paid early on Oct 10 (now), the balance is 26000 from that day, and the Oct 20
 * payment is only the 60.00 left: Oct 20: 26000 + 260 - 6000 = 20260. Nov 20: 20260 + 203 (202.6) -
 * 10000 = 10463. Dec 20: 10463 + 105 (104.63) - 10000 = 568. Jan 20: 568 + 6 (5.68) = 574 -> 0.
 * Interest 260 + 203 + 105 + 6 = 574: the same day, with 5.74 of interest. The next payment is the
 * 60.00 left of 100.00.
 */
import { describe, expect, it } from 'vitest';
import { parseCalDate as d } from '#lib/domain/dates.ts';
import { minor } from '#lib/domain/money.ts';
import { dateText } from '#lib/format.ts';
import { checkIn, owner, paymentConfirmation } from '#lib/server/db/schema.ts';
import { freshDb } from '#lib/server/db/testing.ts';
import { createLoan } from './loans.ts';
import { presentLoans } from './loansView.ts';
import { seedHousehold } from './seed.ts';
import { addItem, addPaidPart, setBalance, setPaidMark } from './store.ts';

const OCT2 = d('2026-10-02');
const NOW = new Date('2026-10-10T12:00:00Z');
const DUE = d('2026-10-20');

async function household(loanAsOf = OCT2) {
	const db = await freshDb();
	await db.insert(owner).values({ id: 1 });
	await seedHousehold(db, { production: false, now: NOW, loans: false });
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
			rateBp: 1200,
			scheduleItemId: Number(item.id),
			minPctBp: null,
			minFloor: null
		},
		loanAsOf
	);
	return { db, plan: Number(item.id) };
}

const phoneLine = async (db: Awaited<ReturnType<typeof household>>['db']) => {
	const page = await presentLoans(db, 1, NOW);
	return { page, loan: page.loans[0] };
};

describe('TSK-817dfa the loans page counts a part paid early', () => {
	it('is Jan 20 with 6.14 of interest when nothing is paid early', async () => {
		const { db } = await household();
		const { page, loan } = await phoneLine(db);
		expect(loan.payoff).toBe(`Paid off by ${dateText(d('2027-01-20'))}, with $6.14 of interest`);
		expect(loan.next).toBe(`Next payment $100.00 on ${dateText(DUE)}`);
		expect(page.debtFree.headline).toBe(`Debt free by ${dateText(d('2027-01-20'))}`);
	});

	it('takes the part off from its own day: 5.74 of interest, not 6.14', async () => {
		const { db, plan } = await household();
		const result = await addPaidPart(
			db,
			1,
			{ itemId: plan, originalDate: DUE, amount: minor(4000), shownLeft: minor(10000) },
			NOW
		);
		expect(result.ok).toBe(true);
		const { page, loan } = await phoneLine(db);
		expect(loan.payoff).toBe(`Paid off by ${dateText(d('2027-01-20'))}, with $5.74 of interest`);
		expect(page.debtFree.headline).toBe(`Debt free by ${dateText(d('2027-01-20'))}`);
	});
});

describe('TSK-817dfa the loans page says what is left of a part-paid payment', () => {
	it('words the next payment as the 60.00 left of 100.00', async () => {
		const { db, plan } = await household();
		await addPaidPart(
			db,
			1,
			{ itemId: plan, originalDate: DUE, amount: minor(4000), shownLeft: minor(10000) },
			NOW
		);
		const { loan } = await phoneLine(db);
		expect(loan.next).toBe(`Next payment $60.00 on ${dateText(DUE)} ($60.00 left of $100.00)`);
	});

	it('moves on to the next month when parts pay the whole payment', async () => {
		const { db, plan } = await household();
		await addPaidPart(
			db,
			1,
			{ itemId: plan, originalDate: DUE, amount: minor(4000), shownLeft: minor(10000) },
			NOW
		);
		await addPaidPart(
			db,
			1,
			{ itemId: plan, originalDate: DUE, amount: minor(6000), shownLeft: minor(6000) },
			new Date('2026-10-10T13:00:00Z')
		);
		const { loan } = await phoneLine(db);
		expect(loan.next).toBe(`Next payment $100.00 on ${dateText(d('2026-11-20'))}`);
	});
});

describe('TSK-068ff0 a loan payment that carries an unpaid amount', () => {
	/*
	 * The loan is 300.00 as of Oct 22, 12% a year (a month's interest is the balance / 100), 100.00 on
	 * the 20th. The Oct 20 payment was answered "not paid" at the Oct 22 update, so 100.00 carries into
	 * Nov 20: 200.00 due then. Now is Oct 23. In minor units:
	 *   Carry only: Nov 20: 30000 + 300 - 20000 = 10300. Dec 20: 10300 + 103 - 10000 = 403. Jan 20:
	 *     403 + 4 = 407 -> 0. Interest 300 + 103 + 4 = 407: Jan 20 2027, $4.07.
	 *   Whole mark on Oct 23, paying its own 100.00 plus the carry, 200.00: Oct 23: 30000 - 20000 =
	 *     10000. Nov 20: +100 -> 10100 (the payment is paid). Dec 20: 10100 + 101 - 10000 = 201. Jan 20:
	 *     201 + 2 = 203 -> 0. Interest 100 + 101 + 2 = 203: Jan 20 2027, $2.03. (Paying only 100.00
	 *     would give Feb 20 and $5.11; counting the carry twice, Nov 20 and $1.00.)
	 *   A part of 20.00 on Oct 23: Oct 23: 30000 - 2000 = 28000. Nov 20: 28000 + 280 - (20000 - 2000) =
	 *     10280. Dec 20: 10280 + 103 - 10000 = 383. Jan 20: 383 + 4 = 387 -> 0. Interest 280 + 103 + 4 =
	 *     387: Jan 20 2027, $3.87.
	 *   The part then a whole mark pays the 180.00 left: Oct 23: 28000, then 28000 - 18000 = 10000 the
	 *     same day, so the same as the whole mark alone: $2.03.
	 */
	const LATER = new Date('2026-10-23T12:00:00Z');
	const NOV = d('2026-11-20');
	const JAN = dateText(d('2027-01-20'));

	async function carrying() {
		const { db, plan } = await household(d('2026-10-22'));
		const [row] = await db
			.insert(checkIn)
			.values({
				ownerId: 1,
				startedAt: '2026-10-22T11:00:00.000Z',
				finishedAt: '2026-10-22T11:05:00.000Z',
				asOf: '2026-10-22'
			})
			.returning({ id: checkIn.id });
		await db.insert(paymentConfirmation).values({
			checkInId: row.id,
			itemId: plan,
			originalDate: '2026-10-20',
			dueDate: '2026-10-20',
			amountMinor: 10000,
			status: 'missed',
			paidMinor: null,
			carries: true
		});
		return { db, plan };
	}
	type Db = Awaited<ReturnType<typeof household>>['db'];
	const loanOf = async (db: Db) => (await presentLoans(db, 1, LATER)).loans[0];
	const part = (db: Db, plan: number, amount: number, shownLeft: number) =>
		addPaidPart(
			db,
			1,
			{
				itemId: plan,
				originalDate: NOV,
				amount: minor(amount),
				shownLeft: minor(shownLeft)
			},
			LATER
		);

	it('says the next payment is the payment and what carried, and the date moves on 4.07 of interest', async () => {
		const { db } = await carrying();
		const loan = await loanOf(db);
		expect(loan.next).toBe(
			`Next payment $200.00 on ${dateText(NOV)} ($100.00 + $100.00 unpaid from Oct 20)`
		);
		expect(loan.payoff).toBe(`Paid off by ${JAN}, with $4.07 of interest`);
	});

	it('with a 50.00 part, says 150.00 left of 200.00, with the carry still unpaid', async () => {
		const { db, plan } = await carrying();
		await part(db, plan, 5000, 20000);
		// The part pays the carry first: 100.00 - 50.00 = 50.00 of it is unpaid.
		expect((await loanOf(db)).next).toBe(
			`Next payment $150.00 on ${dateText(NOV)} ($150.00 left of $200.00, with $50.00 unpaid from Oct 20)`
		);
	});

	it('with a 150.00 part, 50.00 is still left on Nov 20', async () => {
		const { db, plan } = await carrying();
		await part(db, plan, 15000, 20000);
		expect((await loanOf(db)).next).toBe(
			`Next payment $50.00 on ${dateText(NOV)} ($50.00 left of $200.00)`
		);
	});

	it('a 20.00 part on the carried payment leaves 3.87 of interest', async () => {
		const { db, plan } = await carrying();
		await part(db, plan, 2000, 20000);
		expect((await loanOf(db)).payoff).toBe(`Paid off by ${JAN}, with $3.87 of interest`);
	});

	it('a whole mark pays its own amount plus the carry: 2.03 of interest, next is Dec 20', async () => {
		const { db, plan } = await carrying();
		await setPaidMark(db, 1, plan, NOV, true, LATER);
		const loan = await loanOf(db);
		expect(loan.payoff).toBe(`Paid off by ${JAN}, with $2.03 of interest`);
		expect(loan.next).toBe(`Next payment $100.00 on ${dateText(d('2026-12-20'))}`);
	});

	it('a part then a whole mark pays the same 200.00: 2.03', async () => {
		const { db, plan } = await carrying();
		await part(db, plan, 2000, 20000);
		await setPaidMark(db, 1, plan, NOV, true, new Date('2026-10-23T13:00:00Z'));
		expect((await loanOf(db)).payoff).toBe(`Paid off by ${JAN}, with $2.03 of interest`);
	});
});
