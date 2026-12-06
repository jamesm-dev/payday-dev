/*
 * TSK-068ff0, TSK-d69f36: what later payday updates paid toward an unpaid amount (`paidLater`, ADR-0034)
 * lowers what the answer it was left by carries on, and nothing else. Household in fixture.early.ts:
 * phone 5000 on the 25th (started Sep 4 2026). Answers are given at the update on Dec 1, so Oct 25 and
 * Nov 25 are the payments they answer; Dec 25 is the payment the carry goes into.
 * Every amount is worked out by hand in its comment.
 */
import { describe, expect, it } from 'vitest';
import { ledger, entryFor } from './carry.ts';
import { parseCalDate as d } from './dates.ts';
import { minor } from './money.ts';
import type { CarryAnswer, Item, Override } from './schedule.ts';
import { earlyItems } from './fixture.early.ts';
import { answer } from './fixture.carry.ts';

const T1 = '2026-12-01T12:00:00Z';
const later = (a: CarryAnswer, paidLater: number): CarryAnswer => ({
	...a,
	paidLater: minor(paidLater)
});
const walk = (
	carryAnswers: CarryAnswer[],
	over: { items?: readonly Item[]; overrides?: readonly Override[] } = {}
) =>
	ledger({
		items: earlyItems,
		overrides: [],
		today: d('2026-12-10'),
		carryAnswers,
		...over
	});
const dec25 = (l: ReturnType<typeof walk>) => entryFor(l, 'phone', d('2026-12-25'));

describe('TSK-068ff0 paidLater lowers what an answer carries on', () => {
	// Oct 25 not paid (5000 carries into Nov 25); Nov 25 paid 5000 of the 10000 due (5000 + 5000):
	// 10000 - 5000 = 5000 carries into Dec 25. This is the held line of the owner's later update.
	const oct = answer('phone', '2026-10-25', 5000, 0, T1);
	const nov = answer('phone', '2026-11-25', 5000, 5000, T1);

	it('nothing paid later: 5000 carries into Dec 25', () => {
		expect(dec25(walk([oct, nov]))?.carriedIn).toBe(5000);
	});

	it('2000 paid later: 10000 - 5000 - 2000 = 3000 carries', () => {
		const l = walk([oct, later(nov, 2000)]);
		expect(dec25(l)?.carriedIn).toBe(3000);
		expect(entryFor(l, 'phone', d('2026-11-25'))?.carryOut).toBe(3000);
	});

	it('0 paid later changes nothing, however the answer is written', () => {
		expect(dec25(walk([oct, later(nov, 0)]))?.carriedIn).toBe(5000);
	});

	it('5000 paid later clears it: Dec 25 has no carry and no entry', () => {
		const l = walk([oct, later(nov, 5000)]);
		expect(dec25(l)).toBeUndefined();
		expect(l.owedAlone).toEqual([]);
	});

	it('more than is owed clears it and no more: max(0, 5000 - 9000) = 0', () => {
		expect(dec25(walk([oct, later(nov, 9000)]))).toBeUndefined();
	});

	it('paid on the older answer instead: Oct 25 later 5000 leaves Nov 25 its own 5000 - 5000 = 0', () => {
		// Oct carries 5000 - 5000 = 0; Nov due 5000, paid 5000: nothing goes on.
		expect(dec25(walk([later(oct, 5000), nov]))).toBeUndefined();
	});
});

describe('TSK-068ff0 a rent edited after the answer', () => {
	it('Nov 25 is now 6000: not paid at 5000 carries 6000, and 6000 paid later clears it', () => {
		const change: Override = {
			itemId: 'phone',
			originalDate: d('2026-11-25'),
			action: 'change',
			amount: minor(6000)
		};
		const nov = answer('phone', '2026-11-25', 5000, 0, T1);
		expect(dec25(walk([nov], { overrides: [change] }))?.carriedIn).toBe(6000);
		expect(dec25(walk([later(nov, 6000)], { overrides: [change] }))).toBeUndefined();
		expect(dec25(walk([later(nov, 4000)], { overrides: [change] }))?.carriedIn).toBe(2000);
	});
});

describe('TSK-068ff0 a payment settled later, then a later "not paid" of the next one', () => {
	it('Oct 25 not paid, 2000 paid later: 3000 carries; Nov 25 then not paid at 8000 carries 8000', () => {
		// Nov 25 was asked 5000 + the 3000 still unpaid = 8000, answered not paid: 8000 goes on.
		const oct = later(answer('phone', '2026-10-25', 5000, 0, T1), 2000);
		const nov = answer('phone', '2026-11-25', 8000, 0, '2026-12-05T12:00:00Z');
		const l = walk([oct, nov]);
		expect(entryFor(l, 'phone', d('2026-11-25'))?.carriedIn).toBe(3000);
		expect(dec25(l)?.carriedIn).toBe(8000);
	});

	it('two answers each carry their own: Oct fully paid later, Nov not paid carries 5000', () => {
		const oct = later(answer('phone', '2026-10-25', 5000, 0, T1), 5000);
		const nov = answer('phone', '2026-11-25', 5000, 0, T1);
		const l = walk([oct, nov]);
		expect(entryFor(l, 'phone', d('2026-11-25'))?.carriedIn).toBe(0);
		expect(dec25(l)?.carriedIn).toBe(5000);
	});
});

describe('TSK-d69f36 with no next payment, and with a vanished payment', () => {
	it('an ended bill: Nov 25 not paid, 2000 paid later: 5000 - 2000 = 3000 is owed alone', () => {
		const ended: Item[] = earlyItems.map((i) =>
			i.id === 'phone' ? { ...i, endsOn: d('2026-11-30') } : i
		);
		const nov = later(answer('phone', '2026-11-25', 5000, 0, T1), 2000);
		const l = walk([nov], { items: ended });
		expect(l.owedAlone).toMatchObject([{ itemId: 'phone', amount: 3000 }]);
		expect(walk([later(nov, 5000)], { items: ended }).owedAlone).toEqual([]);
	});

	it('a skipped Nov 25 that was answered: 5000 not paid, 1000 paid later: 4000 goes to Dec 25', () => {
		const skip: Override = { itemId: 'phone', originalDate: d('2026-11-25'), action: 'skip' };
		const nov = later(answer('phone', '2026-11-25', 5000, 0, T1), 1000);
		expect(dec25(walk([nov], { overrides: [skip] }))?.carriedIn).toBe(4000);
	});
});

describe('TSK-068ff0 the date a carry dates from follows what is still unpaid of the older one', () => {
	// Oct 25 and Nov 25 both not paid at 5000 each: Nov 25 is due 5000 + 5000 carried = 10000, and
	// 10000 carries into Dec 25. Nov 25 answered asked 10000, paid 0.
	const oct = answer('phone', '2026-10-25', 5000, 0, T1);
	const nov = answer('phone', '2026-11-25', 10000, 0, T1);

	it('nothing paid later: Dec 25 carries 10000, dated from Oct 25 (the older carry is still unpaid)', () => {
		const e = dec25(walk([oct, nov]));
		expect(e?.carriedIn).toBe(10000);
		expect(e?.carriedFrom).toEqual(d('2026-10-25'));
	});

	it('4000 paid later: Dec 25 carries 6000, still dated from Oct 25 (5000 - 4000 of it is left)', () => {
		// olderLeft = max(0, 5000 - 0 - 0 - 4000) = 1000 > 0.
		const e = dec25(walk([oct, later(nov, 4000)]));
		expect(e?.carriedIn).toBe(6000);
		expect(e?.carriedFrom).toEqual(d('2026-10-25'));
	});

	it('5000 or more paid later: the older carry is paid, so Dec 25 dates from Nov 25', () => {
		// 10000 due - 0 - 0 - 6000 = 4000 carries; olderLeft = max(0, 5000 - 6000) = 0.
		const e = dec25(walk([oct, later(nov, 6000)]));
		expect(e?.carriedIn).toBe(4000);
		expect(e?.carriedFrom).toEqual(d('2026-11-25'));
	});
});
