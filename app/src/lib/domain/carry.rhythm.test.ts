/*
 * TSK-08d8cd: a part, a carry and a skipped payment in all three pay rhythms (fixture.rhythm.ts).
 * The base numbers are the ones safeToSpend.rhythm.test.ts already works out by hand; each case
 * here moves them by an amount written out below.
 */
import { describe, expect, it } from 'vitest';
import { entryFor, ledger } from './carry.ts';
import { parseCalDate as d } from './dates.ts';
import { minor } from './money.ts';
import { safeToSpend, type SafeToSpendInput } from './safeToSpend.ts';
import type { Override } from './schedule.ts';
import { monthlyItems, switchItems, twiceItems } from './fixture.rhythm.ts';
import { answer, part } from './fixture.carry.ts';

const skip = (itemId: string, date: string): Override => ({
	itemId,
	originalDate: d(date),
	action: 'skip'
});
const amounts = (r: { reserved: readonly { amount: number }[] }) => r.reserved.map((o) => o.amount);

describe('TSK-08d8cd twice a month (paid on the 15th and the last day)', () => {
	// Today Feb 1, balance 150000 read Jan 31, next payday Feb 15. Held: Jan 15 and Jan 31 = 2 * 5218
	// = 10436. Base: rent Feb 1 80000 + phone Feb 15 4500 reserved: 150000 - 10436 - 84500 = 55064.
	const run = (over: Partial<SafeToSpendInput>) =>
		safeToSpend({
			items: twiceItems,
			overrides: [],
			balance: minor(150000),
			balanceAsOf: d('2026-01-31'),
			today: d('2026-02-01'),
			...over
		});

	it('a part: 1500 on phone Feb 15 and 30000 on rent Mar 1, both made Feb 1', () => {
		// Phone reserved at 4500 - 1500 = 3000; rent (Mar 1) is after Feb 15, not reserved.
		// Off 1500 + 30000 = 31500. 150000 - 10436 - 31500 - (80000 + 3000) = 25064.
		const r = run({
			paidParts: [
				part('phone', '2026-02-15', 1500, '2026-02-01'),
				part('rent', '2026-03-01', 30000, '2026-02-01')
			]
		});
		expect(amounts(r)).toEqual([80000, 3000]);
		expect(r.paidEarlyOff).toBe(31500);
		expect(r.amount).toBe(25064);
	});

	it('a carry: phone Jan 15 asked 4500 paid 1500 puts 3000 into Feb 15', () => {
		// Phone Feb 15 is reserved at 4500 + 3000 = 7500. 150000 - 10436 - (80000 + 7500) = 52064.
		const r = run({ carryAnswers: [answer('phone', '2026-01-15', 4500, 1500)] });
		expect(amounts(r)).toEqual([80000, 7500]);
		expect(r.amount).toBe(52064);
	});

	it('a skip: phone Feb 15 skipped, the 3000 rests in Mar 15 on its own line', () => {
		// Reserved: carry line 3000 (date Jan 15, first), rent 80000. 150000 - 10436 - 83000 = 56564.
		const r = run({
			overrides: [skip('phone', '2026-02-15')],
			carryAnswers: [answer('phone', '2026-01-15', 4500, 1500)]
		});
		expect(amounts(r)).toEqual([3000, 80000]);
		expect(r.amount).toBe(56564);
		const l = ledger({
			items: twiceItems,
			overrides: [skip('phone', '2026-02-15')],
			today: d('2026-02-01'),
			carryAnswers: [answer('phone', '2026-01-15', 4500, 1500)]
		});
		expect(entryFor(l, 'phone', d('2026-03-15'))!.left).toBe(7500);
	});
});

describe('TSK-08d8cd once a month (paid on the last day)', () => {
	// Today Feb 10, balance 200000 read Jan 31, next payday Feb 28. Held: Jan 31 = 10910. Base:
	// rent Feb 1 80000 + phone Feb 15 4500 reserved: 200000 - 10910 - 84500 = 104590.
	const run = (over: Partial<SafeToSpendInput>) =>
		safeToSpend({
			items: monthlyItems,
			overrides: [],
			balance: minor(200000),
			balanceAsOf: d('2026-01-31'),
			today: d('2026-02-10'),
			...over
		});

	it('a part: 2000 on phone Feb 15 and 50000 on rent Mar 1, both made Feb 10', () => {
		// Phone reserved at 2500; rent (Mar 1) is after Feb 28. Off 52000.
		// 200000 - 10910 - 52000 - (80000 + 2500) = 54590.
		const r = run({
			paidParts: [
				part('phone', '2026-02-15', 2000, '2026-02-10'),
				part('rent', '2026-03-01', 50000, '2026-02-10')
			]
		});
		expect(amounts(r)).toEqual([80000, 2500]);
		expect(r.paidEarlyOff).toBe(52000);
		expect(r.amount).toBe(54590);
	});

	it('a carry: phone Jan 15 not paid (4500) puts 4500 into Feb 15', () => {
		// Phone Feb 15 reserved at 9000. 200000 - 10910 - (80000 + 9000) = 100090.
		const r = run({ carryAnswers: [answer('phone', '2026-01-15', 4500, 0)] });
		expect(amounts(r)).toEqual([80000, 9000]);
		expect(r.amount).toBe(100090);
	});

	it('a skip: phone Feb 15 skipped, the 4500 rests in Mar 15, after the next payday: its own line', () => {
		// Reserved: carry 4500, rent 80000. 200000 - 10910 - 84500 = 104590.
		const r = run({
			overrides: [skip('phone', '2026-02-15')],
			carryAnswers: [answer('phone', '2026-01-15', 4500, 0)]
		});
		expect(amounts(r)).toEqual([4500, 80000]);
		expect(r.amount).toBe(104590);
	});
});

describe('TSK-08d8cd across the switch (every 14 days, then the 15th and the last day)', () => {
	// Today Mar 6 (the last old payday), balance 100000 read Mar 6, next payday Mar 15. Held: 5 * 4167
	// = 20835. Base: gym Mar 10 3000 reserved: 100000 - 20835 - 3000 = 76165.
	const run = (over: Partial<SafeToSpendInput>) =>
		safeToSpend({
			items: switchItems,
			overrides: [],
			balance: minor(100000),
			balanceAsOf: d('2026-03-06'),
			today: d('2026-03-06'),
			...over
		});

	it('a part: 1000 on gym Mar 10 and 20000 on the yearly bill, both made Mar 6', () => {
		// Gym reserved at 2000. Yearly held 20835 - 20000 = 835. Off 1000 + 20000 = 21000.
		// 100000 - 835 - 21000 - 2000 = 76165.
		const r = run({
			paidParts: [
				part('gym', '2026-03-10', 1000, '2026-03-06'),
				part('yearly', '2026-12-20', 20000, '2026-03-06')
			]
		});
		expect(amounts(r)).toEqual([2000]);
		expect(r.setAsides.map((s) => s.held)).toEqual([835]);
		expect(r.paidEarlyOff).toBe(21000);
		expect(r.amount).toBe(76165);
	});

	it('a carry: gym Feb 10 asked 3000 paid 1000 puts 2000 into Mar 10', () => {
		// Gym reserved at 3000 + 2000 = 5000. 100000 - 20835 - 5000 = 74165.
		const r = run({ carryAnswers: [answer('gym', '2026-02-10', 3000, 1000)] });
		expect(amounts(r)).toEqual([5000]);
		expect(r.amount).toBe(74165);
	});

	it('a skip: gym Mar 10 skipped, the 2000 rests in Apr 10, after Mar 15: its own line', () => {
		// Reserved: carry 2000 only. 100000 - 20835 - 2000 = 77165.
		const r = run({
			overrides: [skip('gym', '2026-03-10')],
			carryAnswers: [answer('gym', '2026-02-10', 3000, 1000)]
		});
		expect(amounts(r)).toEqual([2000]);
		expect(r.amount).toBe(77165);
	});
});

/*
 * The owner's own example in each rhythm: two parts, the rest paid, the rest not paid, and a carry
 * across two paydays. Same bases as above.
 */
describe('TSK-08d8cd twice a month: two parts, the rest paid or not, a carry across two paydays', () => {
	// Phone Feb 15 4500, in the window; today Feb 1, balance 150000 read Jan 31; base 55064 with rent
	// Feb 1 80000 reserved too; held 10436. Parts 1000 + 1500 paid Feb 1: off 2500, 2000 left.
	const run = (over: Partial<SafeToSpendInput>) =>
		safeToSpend({
			items: twiceItems,
			overrides: [],
			balance: minor(150000),
			balanceAsOf: d('2026-01-31'),
			today: d('2026-02-01'),
			...over
		});
	const two = [
		part('phone', '2026-02-15', 1000, '2026-02-01', '10:00:00Z'),
		part('phone', '2026-02-15', 1500, '2026-02-01', '11:00:00Z')
	];

	it('two parts: phone 2000 left of 4500: 150000 - 10436 - 2500 - (80000 + 2000) = 55064', () => {
		const r = run({ paidParts: two });
		expect(amounts(r)).toEqual([80000, 2000]);
		expect(r.amount).toBe(55064);
	});

	it('the rest paid (2000): off 4500 in all, rent only reserved: 150000 - 10436 - 4500 - 80000 = 55064', () => {
		const r = run({ paidParts: two, carryAnswers: [answer('phone', '2026-02-15', 2000, 2000)] });
		expect(r.paidEarlyOff).toBe(4500);
		expect(r.amount).toBe(55064);
	});

	it('the rest not paid: 2000 goes to Mar 15 (6500 due), held once: 150000 - 10436 - 2500 - 82000 = 55064', () => {
		const answers = [answer('phone', '2026-02-15', 2000, 0)];
		const r = run({ paidParts: two, carryAnswers: answers });
		expect(amounts(r)).toEqual([80000, 2000]);
		expect(r.amount).toBe(55064);
		const l = ledger({
			items: twiceItems,
			overrides: [],
			today: d('2026-02-01'),
			paidParts: two,
			carryAnswers: answers
		});
		expect(entryFor(l, 'phone', d('2026-03-15'))!.left).toBe(6500);
	});

	it('a carry across two paydays: Jan 15 leaves 3000, Feb 15 not paid (7500): Mar 15 due 4500 + 7500', () => {
		// 150000 - 10436 - 80000 (rent) - 7500 (carry line) = 52064.
		const answers = [
			answer('phone', '2026-01-15', 4500, 1500),
			answer('phone', '2026-02-15', 7500, 0)
		];
		const r = run({ carryAnswers: answers });
		expect(r.amount).toBe(52064);
		const l = ledger({
			items: twiceItems,
			overrides: [],
			today: d('2026-02-01'),
			carryAnswers: answers
		});
		const e = entryFor(l, 'phone', d('2026-03-15'))!;
		expect([e.carriedIn, e.left, e.carriedFrom]).toEqual([7500, 12000, d('2026-01-15')]);
	});
});

describe('TSK-08d8cd once a month: two parts, the rest paid or not, a carry across two paydays', () => {
	// Phone Feb 15 4500; today Feb 10, balance 200000 read Jan 31, next payday Feb 28; rent Feb 1
	// reserved; held 10910; base 104590. Parts 1000 + 1500 paid Feb 10: off 2500, 2000 left.
	const run = (over: Partial<SafeToSpendInput>) =>
		safeToSpend({
			items: monthlyItems,
			overrides: [],
			balance: minor(200000),
			balanceAsOf: d('2026-01-31'),
			today: d('2026-02-10'),
			...over
		});
	const two = [
		part('phone', '2026-02-15', 1000, '2026-02-10', '10:00:00Z'),
		part('phone', '2026-02-15', 1500, '2026-02-10', '11:00:00Z')
	];

	it('two parts: 200000 - 10910 - 2500 - (80000 + 2000) = 104590', () => {
		const r = run({ paidParts: two });
		expect(amounts(r)).toEqual([80000, 2000]);
		expect(r.amount).toBe(104590);
	});

	it('the rest paid: 200000 - 10910 - 4500 - 80000 = 104590', () => {
		const r = run({ paidParts: two, carryAnswers: [answer('phone', '2026-02-15', 2000, 2000)] });
		expect(r.amount).toBe(104590);
	});

	it('the rest not paid: 2000 goes to Mar 15 (after Feb 28): 200000 - 10910 - 2500 - 82000 = 104590', () => {
		const r = run({ paidParts: two, carryAnswers: [answer('phone', '2026-02-15', 2000, 0)] });
		expect(r.amount).toBe(104590);
	});

	it('a carry across two paydays: Mar 15 due 4500 + 7500; 200000 - 10910 - 80000 - 7500 = 101590', () => {
		const answers = [
			answer('phone', '2026-01-15', 4500, 1500),
			answer('phone', '2026-02-15', 7500, 0)
		];
		const r = run({ carryAnswers: answers });
		expect(r.amount).toBe(101590);
		const l = ledger({
			items: monthlyItems,
			overrides: [],
			today: d('2026-02-10'),
			carryAnswers: answers
		});
		expect(entryFor(l, 'phone', d('2026-03-15'))!.left).toBe(12000);
	});
});

describe('TSK-08d8cd across the switch: two parts, the rest paid or not, a carry across two paydays', () => {
	// Gym Mar 10 3000; today Mar 6, balance 100000 read Mar 6, next payday Mar 15; held 20835; base
	// 76165. Parts 1000 + 500 paid Mar 6: off 1500, 1500 left.
	const run = (over: Partial<SafeToSpendInput>) =>
		safeToSpend({
			items: switchItems,
			overrides: [],
			balance: minor(100000),
			balanceAsOf: d('2026-03-06'),
			today: d('2026-03-06'),
			...over
		});
	const two = [
		part('gym', '2026-03-10', 1000, '2026-03-06', '10:00:00Z'),
		part('gym', '2026-03-10', 500, '2026-03-06', '11:00:00Z')
	];

	it('two parts: 100000 - 20835 - 1500 - 1500 = 76165', () => {
		const r = run({ paidParts: two });
		expect(amounts(r)).toEqual([1500]);
		expect(r.amount).toBe(76165);
	});

	it('the rest paid: 100000 - 20835 - 3000 = 76165', () => {
		const r = run({ paidParts: two, carryAnswers: [answer('gym', '2026-03-10', 1500, 1500)] });
		expect(r.amount).toBe(76165);
	});

	it('the rest not paid: 1500 goes to Apr 10: 100000 - 20835 - 1500 - 1500 = 76165', () => {
		const r = run({ paidParts: two, carryAnswers: [answer('gym', '2026-03-10', 1500, 0)] });
		expect(r.amount).toBe(76165);
	});

	it('a carry across two paydays: Feb 10 leaves 2000, Mar 10 not paid (5000): Apr 10 due 3000 + 5000', () => {
		// 100000 - 20835 - 5000 = 74165.
		const answers = [answer('gym', '2026-02-10', 3000, 1000), answer('gym', '2026-03-10', 5000, 0)];
		const r = run({ carryAnswers: answers });
		expect(r.amount).toBe(74165);
		const l = ledger({
			items: switchItems,
			overrides: [],
			today: d('2026-03-06'),
			carryAnswers: answers
		});
		expect(entryFor(l, 'gym', d('2026-04-10'))!.left).toBe(8000);
	});
});
