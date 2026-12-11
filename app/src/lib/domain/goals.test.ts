/*
 * TSK-f32499 a goal's progress, by hand. The paydays are the fixture household's: every 14 days from
 * Fri 2026-01-09 (Jan 9, 23 | Feb 6, 20 | Mar 6, 20 | ...), see safeToSpend.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { parseCalDate as d } from './dates.ts';
import { fixtureItems, fixtureOverrides } from './fixture.ts';
import { goalProgress } from './goals.ts';
import { minor } from './money.ts';

const run = (target: number, saved: number, targetOn: string | null, today: string) =>
	goalProgress({
		target: minor(target),
		saved: minor(saved),
		targetOn: targetOn === null ? null : d(targetOn),
		today: d(today),
		items: fixtureItems,
		overrides: fixtureOverrides
	});

describe('TSK-f32499 how far a goal is, and what each paycheck needs', () => {
	it('the demo: a 20,000.00 phone with 2,000.00 in is 10% there, 18,000.00 to go', () => {
		const p = run(2_000_000, 200_000, null, '2026-02-01');
		expect(p).toEqual({ left: 1_800_000, percent: 10, perPaycheck: null });
	});

	it('nothing saved is 0%; a target met or passed is 100% with nothing left', () => {
		expect(run(100_000, 0, null, '2026-02-01').percent).toBe(0);
		expect(run(100_000, 100_000, null, '2026-02-01')).toEqual({
			left: 0,
			percent: 100,
			perPaycheck: null
		});
		expect(run(100_000, 150_000, '2026-03-31', '2026-02-01').left).toBe(0);
	});

	it('rounds down, so it shows 100% only when the target is really met', () => {
		// 99,999 of 100,000 is 99.999%: 99, never 100.
		expect(run(100_000, 99_999, null, '2026-02-01').percent).toBe(99);
		// 1 of 300 is 0.33%: 0.
		expect(run(300, 1, null, '2026-02-01').percent).toBe(0);
	});

	it('with a date: this paycheck and every payday up to it share what is left, rounded up', () => {
		// Today Feb 1, date Mar 20. Paydays after today up to Mar 20: Feb 6, Feb 20, Mar 6, Mar 20 = 4,
		// plus this paycheck = 5. Left 1,800,000 / 5 = 360,000 each.
		expect(run(2_000_000, 200_000, '2026-03-20', '2026-02-01').perPaycheck).toEqual({
			amount: 360_000,
			paychecks: 5
		});
		// Left 100,001 over 5: 20,000.2, rounded up to 20,001 so five of them cover it.
		expect(run(100_001, 0, '2026-03-20', '2026-02-01').perPaycheck).toEqual({
			amount: 20_001,
			paychecks: 5
		});
	});

	it('a date before the next payday leaves this paycheck to do it all', () => {
		// Today Feb 7 (after the Feb 6 payday), date Feb 19: no payday in between, so 1 paycheck.
		expect(run(50_000, 10_000, '2026-02-19', '2026-02-07').perPaycheck).toEqual({
			amount: 40_000,
			paychecks: 1
		});
		// The date is today: this paycheck only.
		expect(run(50_000, 10_000, '2026-02-07', '2026-02-07').perPaycheck?.paychecks).toBe(1);
	});

	it('a date that has passed, or a target met, asks for nothing per paycheck', () => {
		expect(run(50_000, 10_000, '2026-01-31', '2026-02-07').perPaycheck).toBeNull();
		expect(run(50_000, 50_000, '2026-03-20', '2026-02-07').perPaycheck).toBeNull();
	});
});
