/*
 * TSK-d81d7f / TSK-63f12e goal deposits in the number (ADR-0032). A deposit is money moved out to
 * savings: it comes off once, exactly as a logged expense does, in every pay rhythm, and with no
 * goals nothing changes. Which deposits still count (until a newer balance) is the server's rule,
 * the same one logged expenses follow (goals.test.ts); here each count is given.
 *
 * The amounts without a deposit are the hand calculations of the other engine tests:
 *   every 14 days: 310060 (safeToSpend.test.ts, balance 150000 on Oct 2, today Oct 16 2026);
 *   twice a month: 55064 (safeToSpend.rhythm.test.ts, balance 150000 on Jan 31, today Feb 1);
 *   monthly: 104590 (safeToSpend.rhythm.test.ts, balance 200000 on Jan 31, today Feb 10).
 */
import { describe, expect, it } from 'vitest';
import { parseCalDate as d, type CalDate } from './dates.ts';
import { fixtureItems, fixtureOverrides } from './fixture.ts';
import { monthlyItems, twiceItems } from './fixture.rhythm.ts';
import { minor } from './money.ts';
import { safeToSpend, type SafeToSpendInput } from './safeToSpend.ts';
import type { Item, Override } from './schedule.ts';

type Case = {
	rhythm: string;
	items: Item[];
	overrides: Override[];
	balance: number;
	asOf: CalDate;
	today: CalDate;
	without: number;
};

const CASES: Case[] = [
	{
		rhythm: 'every 14 days',
		items: fixtureItems,
		overrides: fixtureOverrides,
		balance: 150000,
		asOf: d('2026-10-02'),
		today: d('2026-10-16'),
		without: 310060
	},
	{
		rhythm: 'twice a month',
		items: twiceItems,
		overrides: [],
		balance: 150000,
		asOf: d('2026-01-31'),
		today: d('2026-02-01'),
		without: 55064
	},
	{
		rhythm: 'monthly',
		items: monthlyItems,
		overrides: [],
		balance: 200000,
		asOf: d('2026-01-31'),
		today: d('2026-02-10'),
		without: 104590
	}
];

const run = (c: Case, extra: Partial<SafeToSpendInput> = {}) =>
	safeToSpend({
		items: c.items,
		overrides: c.overrides,
		balance: minor(c.balance),
		balanceAsOf: c.asOf,
		today: c.today,
		...extra
	});

describe('TSK-d81d7f a goal deposit counts once, in every pay rhythm', () => {
	for (const c of CASES) {
		it(`${c.rhythm}: no goals, no deposits, the same number`, () => {
			expect(run(c).amount).toBe(c.without);
			expect(run(c, { goalDeposits: minor(0) }).amount).toBe(c.without);
		});

		it(`${c.rhythm}: 20,000 put into goals comes off once`, () => {
			// without - 20000, nothing else moves.
			const r = run(c, { goalDeposits: minor(20000) });
			expect(r.amount).toBe(c.without - 20000);
			expect(r.reserved).toEqual(run(c).reserved);
			expect(r.setAsides).toEqual(run(c).setAsides);
		});

		it(`${c.rhythm}: beside logged expenses, each comes off once`, () => {
			// without - 1500 logged - 20000 deposited.
			const r = run(c, { expenses: minor(1500), goalDeposits: minor(20000) });
			expect(r.amount).toBe(c.without - 21500);
		});
	}

	it('a deposit of exactly the number leaves it at zero, with no shortfall', () => {
		// Twice a month: 55064 - 55064 = 0.
		const r = run(CASES[1]!, { goalDeposits: minor(55064) });
		expect(r.amount).toBe(0);
		expect(r.shortfall).toBeNull();
	});

	it('money in goals is gone before the bills, as logged spending is', () => {
		// Monthly: 104590 put in, then 5000 logged. available = 200000 - 10910 held - 5000 - 104590
		// = 79500. Reserved: rent 80000 then phone 4500 = 84500, so the number is -5000, and running
		// totals 80000 and 84500 both pass 79500: rent and the phone are not covered.
		const r = run(CASES[2]!, { expenses: minor(5000), goalDeposits: minor(104590) });
		expect(r.amount).toBe(-5000);
		expect(r.shortfall?.short).toBe(5000);
		expect(r.shortfall?.available).toBe(79500);
		expect(r.shortfall?.uncovered.map((o) => o.itemId)).toEqual(['rent', 'phone']);
		expect(r.shortfall?.cause).toBe('due');
	});
});
