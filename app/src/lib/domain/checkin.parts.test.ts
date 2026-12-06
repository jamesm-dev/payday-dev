/*
 * TSK-817dfa, TSK-068ff0: the payday update with parts and carries (ADR-0034). The early household
 * plus a card bill of 15000 on the 22nd (started Sep 4). Update from since Nov 14 (balance read
 * 09:00Z) to today Nov 25: gym Nov 20 3000, card Nov 22 15000, phone Nov 25 5000 are asked.
 */
import { describe, expect, it } from 'vitest';
import { paymentsSince } from './checkin.ts';
import { parseCalDate as d } from './dates.ts';
import { minor } from './money.ts';
import type { CarryAnswer, Item, PaidMark, PaidPart } from './schedule.ts';
import { earlyItems, mark } from './fixture.early.ts';
import { answer, part } from './fixture.carry.ts';

const card: Item = {
	id: 'card',
	kind: 'bill',
	name: 'Card',
	amount: minor(15000),
	rule: { kind: 'monthly', day: 22 },
	startsOn: d('2026-09-04')
};
const items = [...earlyItems, card];
const update = (
	over: {
		items?: readonly Item[];
		since?: string;
		today?: string;
		marks?: readonly PaidMark[];
		paidParts?: readonly PaidPart[];
		carryAnswers?: readonly CarryAnswer[];
		todayReadAt?: string | null;
	} = {}
) =>
	paymentsSince({
		items: over.items ?? items,
		overrides: [],
		since: d(over.since ?? '2026-11-14'),
		today: d(over.today ?? '2026-11-25'),
		sinceReadAt: '2026-11-14T09:00:00Z',
		marks: over.marks,
		paidParts: over.paidParts,
		carryAnswers: over.carryAnswers,
		todayReadAt: over.todayReadAt
	});
const cardLine = (r: ReturnType<typeof update>) => r.asked.find((o) => o.itemId === 'card');

describe('TSK-d69f36 nothing moves without new data', () => {
	it('empty parts and answers change nothing', () => {
		const base = update();
		expect(update({ paidParts: [], carryAnswers: [] })).toEqual(base);
		expect(base.asked.map((o) => o.amount)).toEqual([3000, 15000, 5000]);
		expect(base.parts).toEqual([]);
		expect(base.carries).toEqual([]);
	});
});

describe('TSK-817dfa a part inside the window', () => {
	it('7500 on the card paid Nov 16 (after since): asked 7500 of 15000, and 7500 is subtracted', () => {
		const r = update({ paidParts: [part('card', '2026-11-22', 7500, '2026-11-16')] });
		expect(cardLine(r)).toMatchObject({ amount: 7500, full: 15000, paidSoFar: 7500 });
		expect(r.parts).toHaveLength(1);
		expect(r.parts[0]).toMatchObject({ paidOn: d('2026-11-16'), inWindow: true, subtract: true });
		expect(r.subtracted.map((o) => o.amount)).toEqual([7500]);
	});

	it('7500 paid Nov 10 (before since): still asked 7500, but the balance holds it: not subtracted', () => {
		const r = update({ paidParts: [part('card', '2026-11-22', 7500, '2026-11-10')] });
		expect(cardLine(r)).toMatchObject({ amount: 7500, full: 15000 });
		expect(r.parts[0]).toMatchObject({ inWindow: true, subtract: false });
		expect(r.subtracted).toEqual([]);
	});

	it('parts that leave nothing: the payment is not asked, and its parts are listed', () => {
		const r = update({
			paidParts: [
				part('card', '2026-11-22', 7500, '2026-11-16'),
				part('card', '2026-11-22', 7500, '2026-11-17')
			]
		});
		expect(cardLine(r)).toBeUndefined();
		expect(r.asked.map((o) => o.itemId)).toEqual(['gym', 'phone']);
		expect(r.parts).toHaveLength(2);
		expect(r.subtracted.map((o) => o.amount)).toEqual([7500, 7500]);
	});

	it('a whole mark after a part: not asked; the mark subtracts only the rest', () => {
		const r = update({
			paidParts: [part('card', '2026-11-22', 5000, '2026-11-16')],
			marks: [mark('card', '2026-11-22', '2026-11-17')]
		});
		expect(cardLine(r)).toBeUndefined();
		expect(r.paidEarly.map((l) => l.occurrence.amount)).toEqual([10000]);
		expect(r.subtracted.map((o) => o.amount).sort()).toEqual([10000, 5000]);
	});
});

describe('TSK-817dfa a part on a payment due after today', () => {
	// Rent Dec 1, part 5000 paid on today (Nov 25) at 10:00Z.
	const p = [part('rent', '2026-12-01', 5000, '2026-11-25', '10:00:00Z')];

	it("made after this update's balance was read: not subtracted, not listed", () => {
		const r = update({ paidParts: p, todayReadAt: '2026-11-25T09:00:00Z' });
		expect(r.parts).toEqual([]);
		expect(r.subtracted).toEqual([]);
	});

	it('made before that read: subtracted and listed, not in the window', () => {
		const r = update({ paidParts: p, todayReadAt: '2026-11-25T11:00:00Z' });
		expect(r.parts).toHaveLength(1);
		expect(r.parts[0]).toMatchObject({ inWindow: false, subtract: true });
		expect(r.subtracted.map((o) => o.amount)).toEqual([5000]);
	});
});

describe("TSK-068ff0 the owner's example: what to ask next time", () => {
	it('the card answered not paid (asked 7500, paid 0): Dec 22 is asked 22500 = 15000 + 7500', () => {
		// Nov 22: 15000 - 7500 (part) - 0 = 7500 carries. The next update: since Nov 25, today Dec 22.
		const r = update({
			since: '2026-11-25',
			today: '2026-12-22',
			paidParts: [part('card', '2026-11-22', 7500, '2026-11-16')],
			carryAnswers: [answer('card', '2026-11-22', 7500, 0, '2026-11-25T12:00:00Z')]
		});
		expect(cardLine(r)).toMatchObject({
			amount: 22500,
			full: 15000,
			carriedIn: 7500,
			carriedFrom: d('2026-11-22')
		});
		expect(r.carries).toEqual([]);
	});
});

describe('TSK-d69f36 carries held on a line of their own are listed to be asked about', () => {
	it('gym ended Nov 10, Oct 20 asked 3000 paid 0: owed alone, with the answer it came from', () => {
		const ended: Item[] = items.map((i) =>
			i.id === 'gym' ? { ...i, endsOn: d('2026-11-10') } : i
		);
		const r = update({
			items: ended,
			carryAnswers: [answer('gym', '2026-10-20', 3000, 0, '2026-10-25T12:00:00Z')]
		});
		expect(r.carries).toEqual([
			{
				itemId: 'gym',
				name: 'Gym',
				kind: 'bill',
				amount: 3000,
				carriedFrom: d('2026-10-20'),
				source: {
					itemId: 'gym',
					originalDate: d('2026-10-20'),
					answeredAt: '2026-10-25T12:00:00Z',
					asked: 3000,
					paid: 0
				}
			}
		]);
	});

	it('rent Nov 1 not paid: 40000 rests in Dec 1, after today: listed, not asked', () => {
		const r = update({
			carryAnswers: [answer('rent', '2026-11-01', 40000, 0, '2026-11-13T12:00:00Z')]
		});
		expect(r.carries.map((c) => [c.itemId, c.amount, c.source.originalDate])).toEqual([
			['rent', 40000, d('2026-11-01')]
		]);
		expect(r.asked.some((o) => o.itemId === 'rent')).toBe(false);
	});

	it('a carry resting in a payment that is asked is inside it, not listed', () => {
		// Phone Oct 25 answered, 3000 into Nov 25 (in the window): asked 8000.
		const r = update({ carryAnswers: [answer('phone', '2026-10-25', 5000, 2000)] });
		expect(r.asked.find((o) => o.itemId === 'phone')).toMatchObject({
			amount: 8000,
			full: 5000,
			carriedIn: 3000
		});
		expect(r.carries).toEqual([]);
	});

	it('a mark made before the answer paid only the payment: its carry is listed, apart', () => {
		// Phone Nov 25 marked Nov 10 (in the window, paid early, not asked); Oct 25 answered Nov 13.
		const r = update({
			marks: [mark('phone', '2026-11-25', '2026-11-10')],
			carryAnswers: [answer('phone', '2026-10-25', 5000, 2000, '2026-11-13T12:00:00Z')]
		});
		expect(r.asked.some((o) => o.itemId === 'phone')).toBe(false);
		expect(r.carries.map((c) => [c.itemId, c.amount])).toEqual([['phone', 3000]]);
	});
});

describe('TSK-068ff0 an answered payment inside the window is asked again at what was unpaid', () => {
	it('gym had a 1000 part, phone had 3000 carried in: asked 2000 and 8000, not 3000 and 5000', () => {
		// Update since Nov 18, today Dec 1. Gym Nov 20: 3000 - 1000 part = 2000 unpaid, answered paid
		// 2000. Phone Nov 25: 5000 + 3000 from Oct 25 = 8000, answered paid 8000.
		const r = update({
			since: '2026-11-18',
			today: '2026-12-01',
			paidParts: [part('gym', '2026-11-20', 1000, '2026-11-16')],
			carryAnswers: [
				answer('phone', '2026-10-25', 5000, 2000, '2026-11-13T12:00:00Z'),
				answer('gym', '2026-11-20', 2000, 2000, '2026-11-27T12:00:00Z'),
				answer('phone', '2026-11-25', 8000, 8000, '2026-11-27T12:00:00Z')
			]
		});
		expect(r.asked.find((o) => o.itemId === 'gym')).toMatchObject({
			amount: 2000,
			full: 3000,
			paidSoFar: 1000
		});
		expect(r.asked.find((o) => o.itemId === 'phone')).toMatchObject({
			amount: 8000,
			full: 5000,
			carriedIn: 3000,
			carriedFrom: d('2026-10-25')
		});
	});
});

describe('TSK-068ff0 an answered payment moved into the window is asked less what was paid later', () => {
	// Phone is 5000 on the 25th. Nov 25 was not paid (5000 carries); 2000 was paid on its held line at a
	// later update. The owner then moves Nov 25 to Dec 6, inside the update from Dec 1 to Dec 10.
	const moved = {
		itemId: 'phone',
		originalDate: d('2026-11-25'),
		action: 'change' as const,
		date: d('2026-12-06')
	};
	const asked = (paidLater: number | undefined) =>
		paymentsSince({
			items,
			overrides: [moved],
			since: d('2026-12-01'),
			today: d('2026-12-10'),
			sinceReadAt: '2026-12-01T09:00:00Z',
			carryAnswers: [
				{
					...answer('phone', '2026-11-25', 5000, 0, '2026-12-01T12:00:00Z'),
					...(paidLater === undefined ? {} : { paidLater: minor(paidLater) })
				}
			]
		}).asked.find((o) => o.itemId === 'phone');

	it('nothing paid later: asked all 5000', () => {
		expect(asked(undefined)?.amount).toBe(5000);
	});

	it('2000 paid later: asked 5000 - 2000 = 3000', () => {
		expect(asked(2000)?.amount).toBe(3000);
	});

	it('5000 or more paid later: nothing is left to ask', () => {
		expect(asked(5000)).toBeUndefined();
		expect(asked(9000)).toBeUndefined();
	});
});

describe('TSK-068ff0 a balance for an earlier day re-opens updates already made', () => {
	// The card's Nov 22 payment (15000) was answered "not paid" at the update of Nov 25; the update of
	// Nov 27 paid 15000 on its own line. Then a balance for Nov 14 is entered and a new update runs to
	// Nov 27, over both: the card's payment is settled, so it is not asked, and the 15000 that left on
	// Nov 27 comes off what the account should hold.
	const notPaidThenPaid = (on: string, amount = 15000): CarryAnswer => ({
		...answer('card', '2026-11-22', 15000, 0, '2026-11-25T12:00:00Z'),
		paidLater: minor(amount),
		paidLaterOn: [{ on: d(on), amount: minor(amount) }]
	});

	it('paid on its own line inside the window: not asked, and subtracted once', () => {
		const r = update({ today: '2026-11-27', carryAnswers: [notPaidThenPaid('2026-11-27')] });
		expect(cardLine(r)).toBeUndefined();
		expect(r.carries).toEqual([]);
		expect(r.subtracted).toEqual([expect.objectContaining({ itemId: 'card', amount: 15000 })]);
	});

	it('6000 paid on its own line inside the window: 9000 still held and asked, 6000 subtracted', () => {
		const r = update({
			today: '2026-11-27',
			carryAnswers: [notPaidThenPaid('2026-11-27', 6000)]
		});
		expect(cardLine(r)?.amount).toBe(9000);
		expect(r.subtracted).toEqual([expect.objectContaining({ itemId: 'card', amount: 6000 })]);
	});

	it('paid on a day the balance already holds (on or before since): nothing subtracted', () => {
		const r = update({
			since: '2026-11-27',
			today: '2026-11-30',
			carryAnswers: [notPaidThenPaid('2026-11-27')]
		});
		expect(r.subtracted).toEqual([]);
	});

	it('without the days (an older caller): nothing subtracted, as before', () => {
		const plain = { ...notPaidThenPaid('2026-11-27'), paidLaterOn: undefined };
		const r = update({ today: '2026-11-27', carryAnswers: [plain] });
		expect(cardLine(r)).toBeUndefined();
		expect(r.subtracted).toEqual([]);
	});
});
