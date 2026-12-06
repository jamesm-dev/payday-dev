/*
 * TSK-068ff0, TSK-08d8cd: a part paid on a loan payment (ADR-0034). The loan pays 15000 on the 20th
 * of each month (item "loan", from Sep 4 2026) at 12% a year, so a month charges 1%:
 * interest = round_half_up(balance x 1200 / 120000). The balance is true on Nov 14, read 09:00Z.
 */
import { describe, expect, it } from 'vitest';
import { parseCalDate as d } from './dates.ts';
import {
	earlyLoanPayments,
	paymentPlanFor,
	projectLoan,
	simulateLoan,
	type Loan
} from './loans.ts';
import { minor } from './money.ts';
import type { Item, PaidMark, PaidPart } from './schedule.ts';
import { mark } from './fixture.early.ts';
import { answer, part } from './fixture.carry.ts';

const FROM = d('2026-11-14');
const READ = '2026-11-14T09:00:00Z';
const loanItem: Item = {
	id: 'loan',
	kind: 'loan-payment',
	name: 'Loan payment',
	amount: minor(15000),
	rule: { kind: 'monthly', day: 20 },
	startsOn: d('2026-09-04')
};
const loan: Loan = {
	id: '1',
	type: 'instalment',
	name: 'Loan',
	balance: minor(100000),
	balanceAsOf: FROM,
	rateBp: 1200,
	scheduleItemId: 'loan',
	minPctBp: null,
	minFloor: null
};
const early = (
	parts: PaidPart[],
	marks: PaidMark[] = [],
	readAt: string | null | undefined = READ
) =>
	earlyLoanPayments({
		itemId: 'loan',
		items: [loanItem],
		overrides: [],
		marks,
		parts,
		asOf: FROM,
		readAt
	});

describe('TSK-d69f36 nothing moves without parts', () => {
	it('no parts: the same result as before, with nothing partly paid', () => {
		const r = early([]);
		expect(r.payments).toEqual([]);
		expect(r.keys).toEqual(new Set());
		expect(r.partsPaid.size).toBe(0);
	});
});

describe('TSK-068ff0 a part on a loan payment', () => {
	it('7500 of the 15000 made Nov 16 (after the balance): a 7500 payment on Nov 16', () => {
		const r = early([part('loan', '2026-11-20', 7500, '2026-11-16')]);
		expect(r.payments).toEqual([{ date: d('2026-11-16'), amount: 7500, key: 'loan|2026-11-20' }]);
		expect(r.partsPaid.get('loan|2026-11-20')).toBe(7500);
		// The payment itself is not early: its rest is assumed on its due date.
		expect(r.keys.size).toBe(0);
	});

	it('made on the balance day with no read time, it is taken as held (a debt errs high)', () => {
		const same = [part('loan', '2026-11-20', 7500, '2026-11-14')];
		const r = early(same, [], null);
		expect(r.payments).toEqual([]);
		expect(r.partsPaid.get('loan|2026-11-20')).toBe(7500);
		// With a read time before it (10:00Z after 09:00Z) it counts.
		expect(early(same).payments).toEqual([
			{ date: d('2026-11-14'), amount: 7500, key: 'loan|2026-11-20' }
		]);
	});

	it('a part made before the balance day is held by it: no payment, but still part-paid', () => {
		const r = early([part('loan', '2026-11-20', 7500, '2026-11-12')]);
		expect(r.payments).toEqual([]);
		expect(r.partsPaid.get('loan|2026-11-20')).toBe(7500);
	});

	it('a whole mark after a part pays only the rest: 7500 + 7500, and the payment is early', () => {
		const r = early(
			[part('loan', '2026-11-20', 7500, '2026-11-16')],
			[mark('loan', '2026-11-20', '2026-11-17')]
		);
		expect(r.payments.map((p) => [p.date, p.amount])).toEqual([
			[d('2026-11-16'), 7500],
			[d('2026-11-17'), 7500]
		]);
		expect(r.keys).toEqual(new Set(['loan|2026-11-20']));
	});
});

describe('TSK-08d8cd the plan and the projection use what is left', () => {
	it('the Nov 20 period pays 7500, the Dec 20 one 15000', () => {
		const r = early([part('loan', '2026-11-20', 7500, '2026-11-16')]);
		const plan = paymentPlanFor(loan, [loanItem], [], FROM, r.keys, r.partsPaid)!;
		expect(plan.periods.slice(0, 2).map((p) => [p.date, p.amount])).toEqual([
			[d('2026-11-20'), 7500],
			[d('2026-12-20'), 15000]
		]);
	});

	it('the balance after the part and the rest: 100000 -> 92500 -> 85925 -> 71784', () => {
		// Nov 16: part 7500: 92500. Nov 20: interest 92500 x 1% = 925, due 93425, pay 7500: 85925.
		// Dec 20: interest 859.25 -> 859, due 86784, pay 15000: 71784.
		const r = early([part('loan', '2026-11-20', 7500, '2026-11-16')]);
		const plan = paymentPlanFor(loan, [loanItem], [], FROM, r.keys, r.partsPaid);
		const sim = simulateLoan(loan, plan, FROM, 1200, r.payments);
		expect(sim.steps.slice(0, 3)).toEqual([
			{ date: d('2026-11-16'), interest: 0, payment: 7500, balance: 92500 },
			{ date: d('2026-11-20'), interest: 925, payment: 7500, balance: 85925 },
			{ date: d('2026-12-20'), interest: 859, payment: 15000, balance: 71784 }
		]);
		expect(projectLoan(loan, plan, FROM, r.payments).kind).toBe('payoff');
	});
});

describe('TSK-068ff0 a whole early mark on a loan payment that carries an unpaid amount', () => {
	// The Oct 20 payment (15000) was answered "not paid" at the update that made the balance (Nov 14,
	// 09:00Z): 15000 carries into Nov 20, which is then due 15000 + 15000 = 30000. A whole mark made
	// on Nov 16 pays what is left, 30000, on Nov 16; without the answer it would be 15000.
	const unpaid = [answer('loan', '2026-10-20', 15000, 0, READ)];
	const run = (carryAnswers?: typeof unpaid) =>
		earlyLoanPayments({
			itemId: 'loan',
			items: [loanItem],
			overrides: [],
			marks: [mark('loan', '2026-11-20', '2026-11-16')],
			asOf: FROM,
			readAt: READ,
			carryAnswers
		});

	it('pays the 30000 that is due on the day it was marked', () => {
		expect(run(unpaid).payments).toEqual([
			{ date: d('2026-11-16'), amount: 30000, key: 'loan|2026-11-20' }
		]);
	});

	it('is the payment alone, 15000, when no answer carried', () => {
		expect(run().payments).toEqual([
			{ date: d('2026-11-16'), amount: 15000, key: 'loan|2026-11-20' }
		]);
	});
});
