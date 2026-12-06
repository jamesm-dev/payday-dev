/*
 * TSK-817dfa, TSK-068ff0: the plan with parts and carries (ADR-0034). Household in fixture.early.ts,
 * the plan from Nov 13 for two paychecks:
 *   Nov 13 pays 100000 and covers (Nov 13, Nov 27]: gym Nov 20 3000 + phone Nov 25 5000 = 8000.
 *   Nov 27 pays 100000 and covers (Nov 27, Dec 11]: rent Dec 1 40000.
 *   Both set aside 7500 toward the car insurance (60000 over 8 paydays, Sep 4 .. Dec 11).
 *   Nov 13 left: 100000 - 8000 - 7500 = 84500. Nov 27 left: 100000 - 40000 - 7500 = 52500.
 */
import { describe, expect, it } from 'vitest';
import { ledger } from './carry.ts';
import { parseCalDate as d } from './dates.ts';
import { owedNow, planPaychecks } from './plan.ts';
import type { CarryAnswer, Item, PaidMark, PaidPart } from './schedule.ts';
import { earlyItems, mark } from './fixture.early.ts';
import { answer, part } from './fixture.carry.ts';

const FROM = d('2026-11-13');
const plan = (
	over: {
		items?: readonly Item[];
		paidMarks?: readonly PaidMark[];
		paidParts?: readonly PaidPart[];
		carryAnswers?: readonly CarryAnswer[];
	} = {}
) =>
	planPaychecks(over.items ?? earlyItems, [], FROM, 2, over.paidMarks ?? [], {
		paidParts: over.paidParts,
		carryAnswers: over.carryAnswers
	});

describe('TSK-d69f36 nothing moves without new data', () => {
	it('empty parts and answers leave every paycheck exactly as before', () => {
		const base = planPaychecks(earlyItems, [], FROM, 2);
		expect(plan({ paidParts: [], carryAnswers: [] })).toEqual(base);
		expect(base.map((p) => p.left)).toEqual([84500, 52500]);
		expect(base.every((p) => p.covers.every((c) => !('full' in c)))).toBe(true);
	});
});

describe('TSK-817dfa a part shows what is left on its line', () => {
	it('20000 on rent (Dec 1): the Nov 27 paycheck holds rent at 20000 of 40000', () => {
		// coversTotal 20000, paidEarlyTotal +20000, left 100000 - 20000 - 7500 = 72500.
		const [first, second] = plan({ paidParts: [part('rent', '2026-12-01', 20000, '2026-11-16')] });
		expect(second.covers[0]).toMatchObject({
			itemId: 'rent',
			amount: 20000,
			full: 40000,
			left: 20000,
			paidSoFar: 20000
		});
		expect(second.coversTotal).toBe(20000);
		expect(second.paidEarlyTotal).toBe(20000);
		expect(second.left).toBe(72500);
		expect(first.left).toBe(84500);
	});

	it('parts paying a payment in full: the line stays, paid early, no longer held', () => {
		// Gym 3000 paid by parts of 1000 and 2000: coversTotal 5000, paidEarlyTotal 3000.
		const [first] = plan({
			paidParts: [
				part('gym', '2026-11-20', 1000, '2026-11-16'),
				part('gym', '2026-11-20', 2000, '2026-11-17')
			]
		});
		const gym = first.covers.find((c) => c.itemId === 'gym')!;
		expect(gym.paidEarly).toBe(true);
		expect(gym.paidOn).toBe(d('2026-11-17'));
		expect(first.coversTotal).toBe(5000);
		expect(first.paidEarlyTotal).toBe(3000);
	});

	it('a whole mark after a part: the whole payment is paid early, as before', () => {
		const [first] = plan({
			paidParts: [part('gym', '2026-11-20', 1000, '2026-11-16')],
			paidMarks: [mark('gym', '2026-11-20', '2026-11-16', '11:00:00Z')]
		});
		expect(first.coversTotal).toBe(5000);
		expect(first.paidEarlyTotal).toBe(3000);
	});

	it('a part on a yearly bill leaves its shares alone; a whole mark still removes them', () => {
		const [first] = plan({ paidParts: [part('insurance', '2026-12-20', 20000, '2026-11-16')] });
		expect(first.setAsides.map((s) => s.share)).toEqual([7500]);
		const [marked] = plan({ paidMarks: [mark('insurance', '2026-12-20', '2026-11-16')] });
		expect(marked.setAsides).toEqual([]);
	});
});

describe('TSK-068ff0 a carry is shown inside the payment it rests in', () => {
	it('phone Oct 25 asked 5000 paid 2000: Nov 25 shows 5000 + 3000 from Oct 25 = 8000', () => {
		// Nov 13 covers 3000 + 8000 = 11000; left 100000 - 11000 - 7500 = 81500.
		const [first] = plan({ carryAnswers: [answer('phone', '2026-10-25', 5000, 2000)] });
		expect(first.covers.find((c) => c.itemId === 'phone')).toMatchObject({
			amount: 8000,
			full: 5000,
			left: 8000,
			carriedIn: 3000,
			carriedFrom: d('2026-10-25')
		});
		expect(first.coversTotal).toBe(11000);
		expect(first.left).toBe(81500);
	});

	it('a carry plus a part: the part pays the carry first, 8000 - 4000 = 4000 left', () => {
		const [first] = plan({
			carryAnswers: [answer('phone', '2026-10-25', 5000, 2000)],
			paidParts: [part('phone', '2026-11-25', 4000, '2026-11-16')]
		});
		const phone = first.covers.find((c) => c.itemId === 'phone')!;
		expect(phone).toMatchObject({ amount: 4000, full: 5000, paidSoFar: 4000 });
		expect(first.coversTotal).toBe(7000);
		expect(first.paidEarlyTotal).toBe(4000);
	});
});

describe('TSK-d69f36 a carry with no payment in any listed paycheck is owed now', () => {
	const owed = (over: Parameters<typeof plan>[0], l: Parameters<typeof ledger>[0]) =>
		owedNow(plan(over), ledger(l), l.items);

	it('a carry resting inside a paycheck is not listed again', () => {
		const answers = [answer('phone', '2026-10-25', 5000, 2000)];
		expect(
			owed(
				{ carryAnswers: answers },
				{ items: earlyItems, overrides: [], today: FROM, carryAnswers: answers }
			)
		).toEqual([]);
	});

	it('gym ended Nov 10, Oct 20 asked 3000 paid 0: 3000 is owed now, in no paycheck total', () => {
		const items: Item[] = earlyItems.map((i) =>
			i.id === 'gym' ? { ...i, endsOn: d('2026-11-10') } : i
		);
		const answers = [answer('gym', '2026-10-20', 3000, 0)];
		const list = owed(
			{ items, carryAnswers: answers },
			{ items, overrides: [], today: FROM, carryAnswers: answers }
		);
		expect(list).toEqual([
			{
				itemId: 'gym',
				name: 'Gym',
				kind: 'bill',
				amount: 3000,
				carriedFrom: d('2026-10-20'),
				apart: false
			}
		]);
		expect(plan({ items, carryAnswers: answers })[0].coversTotal).toBe(5000);
	});

	it('rent Oct 1 answered 10000 of 40000: 30000 rests in Nov 1, before the first payday: owed now', () => {
		const answers = [answer('rent', '2026-10-01', 40000, 10000)];
		const list = owed(
			{ carryAnswers: answers },
			{ items: earlyItems, overrides: [], today: FROM, carryAnswers: answers }
		);
		expect(list.map((o) => [o.itemId, o.amount, o.apart])).toEqual([['rent', 30000, false]]);
	});

	it('a mark made before the answer paid only the payment: its carry is owed now, apart', () => {
		// Phone Nov 25 marked Nov 10, Oct 25 answered Nov 13 (3000 carries): the paycheck shows phone
		// paid early at 5000; the 3000 is owed now.
		const answers = [answer('phone', '2026-10-25', 5000, 2000, '2026-11-13T12:00:00Z')];
		const marks = [mark('phone', '2026-11-25', '2026-11-10')];
		const over = { paidMarks: marks, carryAnswers: answers };
		const list = owed(over, {
			items: earlyItems,
			overrides: [],
			today: FROM,
			paidMarks: marks,
			carryAnswers: answers
		});
		expect(list.map((o) => [o.itemId, o.amount, o.apart])).toEqual([['phone', 3000, true]]);
		const [first] = plan(over);
		expect(first.covers.find((c) => c.itemId === 'phone')!.paidEarly).toBe(true);
		expect(first.coversTotal).toBe(3000);
	});
});

describe('TSK-068ff0 a whole mark that paid the carry too says so', () => {
	it('phone Nov 25 marked Nov 16 after the Oct 25 answer: paid early 8000 = 5000 + 3000 from Oct 25', () => {
		// The mark pays carry 3000 + own 5000 = 8000. Nov 13: coversTotal 3000 (gym), paidEarlyTotal 8000.
		const [first] = plan({
			carryAnswers: [answer('phone', '2026-10-25', 5000, 2000, '2026-11-13T12:00:00Z')],
			paidMarks: [mark('phone', '2026-11-25', '2026-11-16')]
		});
		const line = first.covers.find((c) => c.itemId === 'phone')!;
		expect(line).toMatchObject({
			paidEarly: true,
			amount: 5000,
			carriedIn: 3000,
			carriedFrom: d('2026-10-25')
		});
		expect(first.coversTotal).toBe(3000);
		expect(first.paidEarlyTotal).toBe(8000);
	});
});
