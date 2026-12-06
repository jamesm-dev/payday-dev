/*
 * TSK-817dfa, TSK-068ff0, TSK-d69f36, TSK-08d8cd: part payments and carries in the number
 * (ADR-0034). Household in fixture.early.ts. Today Nov 16, balance 200000 read Nov 14 (09:00 UTC),
 * next payday Nov 27.
 *   Reserved after Nov 14 up to Nov 27: gym Nov 20 3000, phone Nov 25 5000 = 8000. Rent (Dec 1) and
 *   the insurance (Dec 20) are beyond the next payday.
 *   Held: 6 paydays (Sep 4 .. Nov 13) of 7500 = 45000.
 *   Base number: 200000 - 45000 - 8000 = 147000.
 */
import { describe, expect, it } from 'vitest';
import { parseCalDate as d } from './dates.ts';
import { minor } from './money.ts';
import { safeToSpend, type SafeToSpendInput } from './safeToSpend.ts';
import type { Item, Occurrence, Override } from './schedule.ts';
import { earlyItems, mark } from './fixture.early.ts';
import { answer, part } from './fixture.carry.ts';

const READ = '2026-11-14T09:00:00Z';
const run = (over: Partial<SafeToSpendInput> = {}) =>
	safeToSpend({
		items: earlyItems,
		overrides: [],
		balance: minor(200000),
		balanceAsOf: d('2026-11-14'),
		balanceReadAt: READ,
		today: d('2026-11-16'),
		...over
	});
const amounts = (r: { reserved: readonly Occurrence[] }) => r.reserved.map((o) => o.amount);

describe('TSK-d69f36 nothing moves without new data', () => {
	it('empty parts and answers leave every number and every line exactly as before', () => {
		const base = run();
		const same = run({ paidParts: [], carryAnswers: [] });
		expect(base.amount).toBe(147000);
		expect(same).toEqual(base);
		expect(base.reserved.every((o) => !('full' in o) && !('carry' in o))).toBe(true);
		expect('partsPaid' in same && same.partsPaid).toEqual([]);
	});

	it('an old "did not go out" stays on its own line and never carries into the next payment', () => {
		// Phone Oct 25 5000 outstanding (an old answer): 200000 - 45000 - 5000 - 3000 - 5000 = 142000.
		const outstanding: Occurrence = {
			itemId: 'phone',
			kind: 'bill',
			name: 'Phone',
			date: d('2026-10-25'),
			amount: minor(5000),
			originalDate: d('2026-10-25')
		};
		const r = run({ outstanding: [outstanding] });
		expect(amounts(r)).toEqual([5000, 3000, 5000]);
		expect(r.reserved[0]).toEqual(outstanding);
		expect(r.amount).toBe(142000);
	});
});

describe('TSK-817dfa a part paid early comes off the number', () => {
	it('1: 20000 on rent (Dec 1) paid Nov 16: off 20000, 147000 - 20000 = 127000', () => {
		const r = run({ paidParts: [part('rent', '2026-12-01', 20000, '2026-11-16')] });
		expect(r.paidEarlyOff).toBe(20000);
		expect(r.amount).toBe(127000);
		expect(amounts(r)).toEqual([3000, 5000]);
		expect(r.paidEarly).toEqual([]);
		expect(r.partsPaid.map((p) => [p.occurrence.itemId, p.amount, p.countsOff])).toEqual([
			['rent', 20000, true]
		]);
	});

	it('2: 1000 on gym (Nov 20) paid Nov 16: gym reserved at 2000 of 3000, off 1000: 147000', () => {
		// 200000 - 45000 - 1000 (off) - 2000 (gym) - 5000 (phone) = 147000.
		const r = run({ paidParts: [part('gym', '2026-11-20', 1000, '2026-11-16')] });
		expect(amounts(r)).toEqual([2000, 5000]);
		expect(r.reserved[0]).toMatchObject({ itemId: 'gym', amount: 2000, full: 3000 });
		expect(r.paidEarlyOff).toBe(1000);
		expect(r.amount).toBe(147000);
	});

	it('3: case 2 plus the whole mark on gym at 11:00: gym is no longer reserved, 1000 + 2000 off', () => {
		// 200000 - 45000 - 3000 (off) - 5000 (phone) = 147000.
		const r = run({
			paidParts: [part('gym', '2026-11-20', 1000, '2026-11-16')],
			paidMarks: [mark('gym', '2026-11-20', '2026-11-16', '11:00:00Z')]
		});
		expect(amounts(r)).toEqual([5000]);
		expect(r.paidEarlyOff).toBe(3000);
		expect(r.amount).toBe(147000);
		expect(r.paidEarly.map((e) => e.occurrence.itemId)).toEqual(['gym']);
		expect(r.partsPaid).toHaveLength(1);
	});

	it('4: parts of 10000 (Nov 15) and 15000 (Nov 16) on rent: off 25000, 147000 - 25000 = 122000', () => {
		const r = run({
			paidParts: [
				part('rent', '2026-12-01', 10000, '2026-11-15'),
				part('rent', '2026-12-01', 15000, '2026-11-16')
			]
		});
		expect(r.paidEarlyOff).toBe(25000);
		expect(r.amount).toBe(122000);
	});

	it('5: parts of 30000 then 20000 on rent 40000: nothing left, but all 50000 left the account: 97000', () => {
		// The cap only limits what is left (0) and what carries; money that left is gone.
		// 147000 - 50000 = 97000.
		const r = run({
			paidParts: [
				part('rent', '2026-12-01', 30000, '2026-11-15'),
				part('rent', '2026-12-01', 20000, '2026-11-16')
			]
		});
		expect(r.paidEarlyOff).toBe(50000);
		expect(r.amount).toBe(97000);
		expect(r.partsPaid.map((p) => p.amount)).toEqual([30000, 20000]);
	});

	it('5b: parts of 40000 on rent, then rent changed to 30000: off 40000, left 0: 107000', () => {
		// 147000 - 40000 = 107000.
		const change: Override = {
			itemId: 'rent',
			originalDate: d('2026-12-01'),
			action: 'change',
			amount: minor(30000)
		};
		const r = run({
			overrides: [change],
			paidParts: [part('rent', '2026-12-01', 40000, '2026-11-16')]
		});
		expect(r.paidEarlyOff).toBe(40000);
		expect(r.amount).toBe(107000);
	});

	it('6: a part the balance already holds is not taken off', () => {
		// Paid Nov 13: before the balance day. Paid Nov 14 08:00Z: before the 09:00Z read. Same: 147000.
		const nov13 = run({ paidParts: [part('rent', '2026-12-01', 20000, '2026-11-13')] });
		expect(nov13.paidEarlyOff).toBe(0);
		expect(nov13.amount).toBe(147000);
		const early = run({
			paidParts: [part('rent', '2026-12-01', 20000, '2026-11-14', '08:00:00Z')]
		});
		expect(early.paidEarlyOff).toBe(0);
		expect(early.amount).toBe(147000);
		// 10:00Z is after the read: off 20000, 127000.
		const late = run({ paidParts: [part('rent', '2026-12-01', 20000, '2026-11-14', '10:00:00Z')] });
		expect(late.paidEarlyOff).toBe(20000);
		expect(late.amount).toBe(127000);
		expect(nov13.partsPaid[0].countsOff).toBe(false);
	});

	it('a part on a payment due the same day it was made is not early: nothing counts', () => {
		const r = run({ paidParts: [part('gym', '2026-11-20', 1000, '2026-11-20')] });
		expect(r.amount).toBe(147000);
		expect(r.partsPaid).toEqual([]);
	});

	it('a part paying all of a reserved payment drops its line', () => {
		// Gym 3000 in parts of 3000: not reserved, off 3000: 200000 - 45000 - 3000 - 5000 = 147000.
		const r = run({ paidParts: [part('gym', '2026-11-20', 3000, '2026-11-16')] });
		expect(amounts(r)).toEqual([5000]);
		expect(r.amount).toBe(147000);
	});
});

describe('TSK-068ff0 a carry is held back in full, once', () => {
	it('7: phone Oct 25 asked 5000 paid 2000: Nov 25 is reserved at 5000 + 3000 = 8000, 144000', () => {
		// 200000 - 45000 - 3000 (gym) - 8000 (phone) = 144000.
		const r = run({ carryAnswers: [answer('phone', '2026-10-25', 5000, 2000)] });
		expect(amounts(r)).toEqual([3000, 8000]);
		expect(r.reserved[1]).toMatchObject({
			itemId: 'phone',
			amount: 8000,
			full: 5000,
			carriedIn: 3000,
			carriedFrom: d('2026-10-25')
		});
		expect(r.amount).toBe(144000);
	});

	it('8: rent Nov 1 not paid: 40000 rests in Dec 1, after the next payday, so it is its own line', () => {
		// 147000 - 40000 = 107000, the same as an old outstanding rent Nov 1.
		const r = run({ carryAnswers: [answer('rent', '2026-11-01', 40000, 0)] });
		expect(amounts(r)).toEqual([40000, 3000, 5000]);
		expect(r.reserved[0]).toMatchObject({
			itemId: 'rent',
			carry: true,
			carriedFrom: d('2026-11-01')
		});
		expect(r.amount).toBe(107000);
		const old = run({
			outstanding: [
				{
					itemId: 'rent',
					kind: 'bill',
					name: 'Rent',
					date: d('2026-11-01'),
					amount: minor(40000),
					originalDate: d('2026-11-01')
				}
			]
		});
		expect(old.amount).toBe(107000);
	});

	it('9: case 8 plus a part of 30000 on Dec 1 paid Nov 16: the carry is paid first, 10000 left on its line', () => {
		// Off 30000; carry line 10000. 147000 - 10000 - 30000 = 107000.
		const a = answer('rent', '2026-11-01', 40000, 0);
		const r = run({
			carryAnswers: [a],
			paidParts: [part('rent', '2026-12-01', 30000, '2026-11-16')]
		});
		expect(amounts(r)).toEqual([10000, 3000, 5000]);
		expect(r.paidEarlyOff).toBe(30000);
		expect(r.amount).toBe(107000);
		// A part of 50000: no carry line, off 50000: 147000 - 50000 = 97000.
		const more = run({
			carryAnswers: [a],
			paidParts: [part('rent', '2026-12-01', 50000, '2026-11-16')]
		});
		expect(amounts(more)).toEqual([3000, 5000]);
		expect(more.paidEarlyOff).toBe(50000);
		expect(more.amount).toBe(97000);
	});

	it('10: case 7 with phone Nov 25 skipped: the 3000 rests in Dec 25, its own line: 149000', () => {
		// 200000 - 45000 - 3000 (carry line) - 3000 (gym) = 149000.
		const skip: Override = { itemId: 'phone', originalDate: d('2026-11-25'), action: 'skip' };
		const r = run({
			overrides: [skip],
			carryAnswers: [answer('phone', '2026-10-25', 5000, 2000)]
		});
		expect(amounts(r)).toEqual([3000, 3000]);
		expect(r.reserved[0]).toMatchObject({ itemId: 'phone', carry: true });
		expect(r.amount).toBe(149000);
	});

	it('13: a chain across two paydays is held once, in the payment where it rests', () => {
		// Phone Sep 25 asked 5000 paid 2000 -> 3000; Oct 25 asked 8000 paid 0 -> 8000; Nov 25 due
		// 5000 + 8000 = 13000. 200000 - 45000 - 3000 (gym) - 13000 = 139000.
		const r = run({
			carryAnswers: [
				answer('phone', '2026-09-25', 5000, 2000),
				answer('phone', '2026-10-25', 8000, 0)
			]
		});
		expect(amounts(r)).toEqual([3000, 13000]);
		expect(r.reserved[1]).toMatchObject({
			full: 5000,
			carriedIn: 8000,
			carriedFrom: d('2026-09-25')
		});
		expect(r.amount).toBe(139000);
	});

	it('a part on the payment the carry rests in is taken from the carry first', () => {
		// Phone Nov 25: 3000 carried + 5000 own; part 4000 paid Nov 16: carry 0, own 4000 left.
		// Off 4000; reserved gym 3000 + phone 4000. 200000 - 45000 - 4000 - 3000 - 4000 = 144000.
		const r = run({
			carryAnswers: [answer('phone', '2026-10-25', 5000, 2000)],
			paidParts: [part('phone', '2026-11-25', 4000, '2026-11-16')]
		});
		expect(amounts(r)).toEqual([3000, 4000]);
		expect(r.paidEarlyOff).toBe(4000);
		expect(r.amount).toBe(144000);
	});

	it('the whole mark on a payment with a carry in pays carry and own: off 8000, nothing reserved', () => {
		// 200000 - 45000 - 8000 (off) - 3000 (gym) = 144000, the same as before the mark.
		const r = run({
			carryAnswers: [answer('phone', '2026-10-25', 5000, 2000)],
			paidMarks: [mark('phone', '2026-11-25', '2026-11-16')]
		});
		expect(amounts(r)).toEqual([3000]);
		expect(r.paidEarlyOff).toBe(8000);
		expect(r.amount).toBe(144000);
	});

	it('a carry resting on or before the balance day, unanswered, is its own line', () => {
		// Rent Oct 1 answered 10000 of 40000: 30000 rests in Nov 1, before the balance day (Nov 14).
		// Held on its own line: 147000 - 30000 = 117000. Nov 1 itself is not reserved (balance holds it).
		const r = run({ carryAnswers: [answer('rent', '2026-10-01', 40000, 10000)] });
		expect(amounts(r)).toEqual([30000, 3000, 5000]);
		expect(r.amount).toBe(117000);
	});

	it('an answered payment inside the window is not reserved again: its carry is what is owed', () => {
		// Gym Nov 20 answered not paid (3000): 3000 rests in Dec 20, after the next payday: own line.
		// Reserved: carry 3000, phone 5000: 200000 - 45000 - 3000 - 5000 = 147000.
		const r = run({ carryAnswers: [answer('gym', '2026-11-20', 3000, 0)] });
		expect(amounts(r)).toEqual([3000, 5000]);
		expect(r.reserved[0]).toMatchObject({ carry: true, itemId: 'gym' });
		expect(r.amount).toBe(147000);
	});
});

describe('TSK-d69f36 a payment with no next payment is still owed', () => {
	it('11: gym ending Nov 10, Oct 20 asked 3000 paid 0: owed alone, 3000 held with phone 5000: 147000', () => {
		// 200000 - 45000 - 3000 (owed) - 5000 (phone) = 147000.
		const items: Item[] = earlyItems.map((i) =>
			i.id === 'gym' ? { ...i, endsOn: d('2026-11-10') } : i
		);
		const r = run({ items, carryAnswers: [answer('gym', '2026-10-20', 3000, 0)] });
		expect(amounts(r)).toEqual([3000, 5000]);
		expect(r.reserved[0]).toMatchObject({
			itemId: 'gym',
			carry: true,
			carriedFrom: d('2026-10-20')
		});
		expect(r.amount).toBe(147000);
	});
});

describe('TSK-817dfa yearly set-asides: parts use the money already set aside first', () => {
	it('12: 20000 on the car insurance (Dec 20): held 45000 - 20000 = 25000, off 20000, 147000', () => {
		// 200000 - 25000 - 20000 - 8000 = 147000.
		const r = run({ paidParts: [part('insurance', '2026-12-20', 20000, '2026-11-16')] });
		expect(r.setAsides[0].held).toBe(25000);
		expect(r.setAsides[0].amount).toBe(60000);
		expect(r.paidEarlyOff).toBe(20000);
		expect(r.amount).toBe(147000);
	});

	it('12: a part of 50000: nothing held, off 50000: 200000 - 0 - 50000 - 8000 = 142000', () => {
		const r = run({ paidParts: [part('insurance', '2026-12-20', 50000, '2026-11-16')] });
		expect(r.setAsides[0].held).toBe(0);
		expect(r.paidEarlyOff).toBe(50000);
		expect(r.amount).toBe(142000);
	});

	it('a whole early mark still removes the set-aside, as before', () => {
		const r = run({ paidMarks: [mark('insurance', '2026-12-20', '2026-11-16')] });
		expect(r.setAsides).toEqual([]);
		expect(r.paidEarlyOff).toBe(60000);
		expect(r.amount).toBe(200000 - 60000 - 8000);
	});
});

describe('TSK-d69f36 an answer whose payment was skipped afterwards still carries', () => {
	it('case 7 with phone Oct 25 skipped: 3000 still rests in Nov 25, reserved 8000: 144000', () => {
		// 200000 - 45000 - 3000 (gym) - 8000 (phone 5000 + 3000) = 144000.
		const skip: Override = { itemId: 'phone', originalDate: d('2026-10-25'), action: 'skip' };
		const r = run({
			overrides: [skip],
			carryAnswers: [answer('phone', '2026-10-25', 5000, 2000)]
		});
		expect(amounts(r)).toEqual([3000, 8000]);
		expect(r.amount).toBe(144000);
	});
});

describe('TSK-068ff0 a whole mark made before the answer does not pay what the answer carried', () => {
	it('phone Nov 25 marked Nov 10, Oct 25 answered Nov 13 (3000 carries): 149000, not 152000', () => {
		// The mark (Nov 10) is before the balance, so it is not off. Reserved: gym 3000 and the
		// carry's own line 3000. 200000 - 45000 - 3000 - 3000 = 149000.
		const r = run({
			paidMarks: [mark('phone', '2026-11-25', '2026-11-10')],
			carryAnswers: [answer('phone', '2026-10-25', 5000, 2000, '2026-11-13T12:00:00.000Z')]
		});
		expect(amounts(r)).toEqual([3000, 3000]);
		expect(r.reserved[0]).toMatchObject({ carry: true, itemId: 'phone' });
		expect(r.amount).toBe(149000);
	});

	it('rent Dec 1 marked Nov 10, Nov 1 answered not paid Nov 13: 40000 is still held: 107000', () => {
		// 147000 - 40000 (the carry's line) = 107000.
		const r = run({
			paidMarks: [mark('rent', '2026-12-01', '2026-11-10')],
			carryAnswers: [answer('rent', '2026-11-01', 40000, 0, '2026-11-13T12:00:00.000Z')]
		});
		expect(r.amount).toBe(107000);
	});
});

describe('TSK-068ff0 an answer on a payment dated after the balance', () => {
	it('gym Nov 20 answered paid 3000: that money comes off: 147000', () => {
		// Reserved phone 5000; off 3000. 200000 - 45000 - 3000 - 5000 = 147000.
		const r = run({ carryAnswers: [answer('gym', '2026-11-20', 3000, 3000)] });
		expect(r.paidEarlyOff).toBe(3000);
		expect(amounts(r)).toEqual([5000]);
		expect(r.amount).toBe(147000);
	});

	it('gym Nov 20 answered paid 1000 of 3000: off 1000, 2000 carried on its own line: 147000', () => {
		// 200000 - 45000 - 1000 - 2000 (carry, Dec 20) - 5000 = 147000.
		const r = run({ carryAnswers: [answer('gym', '2026-11-20', 3000, 1000)] });
		expect(r.paidEarlyOff).toBe(1000);
		expect(amounts(r)).toEqual([2000, 5000]);
		expect(r.amount).toBe(147000);
	});
});

describe("TSK-068ff0 the owner's own example in the number", () => {
	// A 15000 bill on the 22nd, in the window. Without anything it is reserved with gym and phone:
	// 200000 - 45000 - (3000 + 5000 + 15000) = 132000. A part of 7500 paid Nov 16.
	const card: Item = {
		id: 'card',
		kind: 'bill',
		name: 'Card',
		amount: minor(15000),
		rule: { kind: 'monthly', day: 22 },
		startsOn: d('2026-09-04')
	};
	const items = [...earlyItems, card];
	const half = part('card', '2026-11-22', 7500, '2026-11-16');

	it('the part: 7500 left of 15000, 7500 off: 132000', () => {
		const r = run({ items, paidParts: [half] });
		expect(r.reserved.find((o) => o.itemId === 'card')).toMatchObject({
			amount: 7500,
			full: 15000
		});
		expect(r.amount).toBe(132000);
	});

	it('the rest answered paid: 7500 + 7500 off, nothing carries: 132000', () => {
		const r = run({
			items,
			paidParts: [half],
			carryAnswers: [answer('card', '2026-11-22', 7500, 7500)]
		});
		expect(r.paidEarlyOff).toBe(15000);
		expect(r.reserved.some((o) => o.itemId === 'card')).toBe(false);
		expect(r.amount).toBe(132000);
	});

	it('the rest answered not paid: the 7500 is held once, on its own line: 132000', () => {
		// 200000 - 45000 - 3000 - 5000 - 7500 (part off) - 7500 (carry, rests in Dec 22) = 132000.
		const r = run({
			items,
			paidParts: [half],
			carryAnswers: [answer('card', '2026-11-22', 7500, 0)]
		});
		expect(r.reserved.filter((o) => o.itemId === 'card').map((o) => o.amount)).toEqual([7500]);
		expect(r.paidEarlyOff).toBe(7500);
		expect(r.amount).toBe(132000);
	});
});

describe('TSK-d69f36 parts on a payment that was skipped afterwards still came off', () => {
	const skipNov: Override = { itemId: 'phone', originalDate: d('2026-11-25'), action: 'skip' };
	const oct = answer('phone', '2026-10-25', 5000, 2000);

	it('carry 3000 into Nov 25, a part of 4000 made Nov 16, Nov 25 skipped: 148000', () => {
		// Off 4000; the carry is paid, nothing reaches Dec 25. 200000 - 45000 - 4000 - 3000 (gym) = 148000.
		const r = run({
			overrides: [skipNov],
			carryAnswers: [oct],
			paidParts: [part('phone', '2026-11-25', 4000, '2026-11-16')]
		});
		expect(r.paidEarlyOff).toBe(4000);
		expect(amounts(r)).toEqual([3000]);
		expect(r.amount).toBe(148000);
	});

	it('a part of 2000: 1000 of the carry goes to Dec 25 on its own line: 149000', () => {
		// 200000 - 45000 - 2000 (off) - 1000 (carry) - 3000 (gym) = 149000.
		const r = run({
			overrides: [skipNov],
			carryAnswers: [oct],
			paidParts: [part('phone', '2026-11-25', 2000, '2026-11-16')]
		});
		expect(amounts(r)).toEqual([1000, 3000]);
		expect(r.amount).toBe(149000);
	});
});

describe('TSK-068ff0 parts made before the answer pay the payment, not the carry', () => {
	// Oct 25 answered Nov 13 (asked 5000, paid 2000): 3000 carries into Nov 25 (own 5000). A part and
	// the whole mark were made Nov 10 and Nov 11, before that answer, so they paid Nov 25's own 5000.
	// All before the balance (Nov 14): none comes off. Reserved gym 3000 + the carry's line 3000.
	// 200000 - 45000 - 3000 - 3000 = 149000.
	const a = answer('phone', '2026-10-25', 5000, 2000, '2026-11-13T12:00:00.000Z');

	it('a part of 4000 then the mark: the mark pays the 1000 left, the 3000 carry is still held', () => {
		const r = run({
			carryAnswers: [a],
			paidParts: [part('phone', '2026-11-25', 4000, '2026-11-10')],
			paidMarks: [mark('phone', '2026-11-25', '2026-11-11')]
		});
		expect(amounts(r)).toEqual([3000, 3000]);
		expect(r.amount).toBe(149000);
	});

	it('a part of 2000 then the mark: the mark pays the 3000 left of its own, the carry is held', () => {
		const r = run({
			carryAnswers: [a],
			paidParts: [part('phone', '2026-11-25', 2000, '2026-11-10')],
			paidMarks: [mark('phone', '2026-11-25', '2026-11-11')]
		});
		expect(amounts(r)).toEqual([3000, 3000]);
		expect(r.amount).toBe(149000);
	});
});

describe('TSK-d69f36 an answered payment that had a part and then vanished, in the number', () => {
	const part2000 = part('phone', '2026-10-25', 2000, '2026-10-20');
	const a = answer('phone', '2026-10-25', 3000, 0, '2026-10-30T12:00:00Z');

	it('Oct 25 skipped: the 3000 rests in Nov 25: 200000 - 45000 - 3000 - 8000 = 144000', () => {
		const skip: Override = { itemId: 'phone', originalDate: d('2026-10-25'), action: 'skip' };
		const r = run({ overrides: [skip], paidParts: [part2000], carryAnswers: [a] });
		expect(r.amount).toBe(144000);
	});

	it('phone ended Oct 24: owed alone 3000: 200000 - 45000 - 3000 (gym) - 3000 = 149000', () => {
		const items: Item[] = earlyItems.map((i) =>
			i.id === 'phone' ? { ...i, endsOn: d('2026-10-24') } : i
		);
		const r = run({ items, paidParts: [part2000], carryAnswers: [a] });
		expect(r.amount).toBe(149000);
	});
});

describe('TSK-068ff0 a chain is judged by its latest answer', () => {
	it('Sep 25 answered Nov 13 not paid, Oct 25 answered Oct 30 paid 5000, Nov 25 marked Nov 10: 147000', () => {
		// Sep 25 leaves 5000; Oct 25 due 10000, paid 5000: 5000 carries. The latest answer (Nov 13) is
		// after the mark (Nov 10), so the mark paid only Nov 25's own: the 5000 carry is held.
		// 200000 - 45000 - 3000 (gym) - 5000 = 147000.
		const r = run({
			paidMarks: [mark('phone', '2026-11-25', '2026-11-10')],
			carryAnswers: [
				answer('phone', '2026-09-25', 5000, 0, '2026-11-13T12:00:00.000Z'),
				answer('phone', '2026-10-25', 10000, 5000, '2026-10-30T12:00:00.000Z')
			]
		});
		expect(r.amount).toBe(147000);
	});

	it('answered in order (Oct 20, then Oct 30), the mark of Nov 11 paid it all: 152000', () => {
		// The mark is after both answers and pays the 5000 carry too: nothing held but gym.
		// 200000 - 45000 - 3000 = 152000.
		const r = run({
			paidMarks: [mark('phone', '2026-11-25', '2026-11-11')],
			carryAnswers: [
				answer('phone', '2026-09-25', 5000, 0, '2026-10-20T12:00:00.000Z'),
				answer('phone', '2026-10-25', 10000, 5000, '2026-10-30T12:00:00.000Z')
			]
		});
		expect(r.amount).toBe(152000);
	});

	it('an answeredAt that does not parse counts as after the mark: 149000', () => {
		// 200000 - 45000 - 3000 - 3000 = 149000.
		const r = run({
			paidMarks: [mark('phone', '2026-11-25', '2026-11-10')],
			carryAnswers: [answer('phone', '2026-10-25', 5000, 2000, '')]
		});
		expect(r.amount).toBe(149000);
	});
});
