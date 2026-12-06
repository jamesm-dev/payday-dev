/*
 * TSK-817dfa, TSK-068ff0, TSK-d69f36, TSK-08d8cd: the walk over each item's occurrences that the
 * number, the plan and the check-in all read (ADR-0034). Household in fixture.early.ts: gym 3000 on
 * the 20th, phone 5000 on the 25th, rent 40000 on the 1st, all started Sep 4 2026. Today Nov 16.
 * Every amount below is worked out by hand in its comment.
 */
import { describe, expect, it } from 'vitest';
import { ledger, leftOn, entryFor, type Ledger } from './carry.ts';
import { parseCalDate as d } from './dates.ts';
import { minor } from './money.ts';
import {
	expand,
	type CarryAnswer,
	type Item,
	type Override,
	type PaidMark,
	type PaidPart
} from './schedule.ts';
import { earlyItems, mark } from './fixture.early.ts';
import { answer, part } from './fixture.carry.ts';

const TODAY = d('2026-11-16');
const walk = (
	over: {
		items?: readonly Item[];
		overrides?: readonly Override[];
		paidParts?: readonly PaidPart[];
		paidMarks?: readonly PaidMark[];
		carryAnswers?: readonly CarryAnswer[];
		missed?: ReadonlySet<string>;
	} = {}
): Ledger => ledger({ items: earlyItems, overrides: [], today: TODAY, ...over });
const at = (l: Ledger, id: string, due: string) => entryFor(l, id, d(due));

describe('TSK-d69f36 nothing moves without new data', () => {
	it('no parts and no answers: an empty walk', () => {
		const l = walk();
		expect(l.entries.size).toBe(0);
		expect(l.owedAlone).toEqual([]);
		expect(walk({ paidParts: [], carryAnswers: [] }).entries.size).toBe(0);
	});

	it('a whole mark alone makes no entry: it is an early payment as before', () => {
		const l = walk({ paidMarks: [mark('gym', '2026-11-20', '2026-11-16')] });
		expect(l.entries.size).toBe(0);
	});

	it('leftOn is the occurrence amount when there is no entry', () => {
		const occ = expand(earlyItems, [], d('2026-11-20'), d('2026-11-20'))[0];
		expect(leftOn(walk(), occ)).toBe(3000);
	});
});

describe('TSK-817dfa a part leaves the rest', () => {
	it('a part of 20000 on rent 40000 (Dec 1): 20000 left', () => {
		const e = at(
			walk({ paidParts: [part('rent', '2026-12-01', 20000, '2026-11-16')] }),
			'rent',
			'2026-12-01'
		)!;
		expect(e.partsTotal).toBe(20000);
		expect(e.left).toBe(20000);
		expect(e.carriedIn).toBe(0);
	});

	it('two parts of 10000 and 15000 add up: 40000 - 25000 = 15000 left', () => {
		const e = at(
			walk({
				paidParts: [
					part('rent', '2026-12-01', 15000, '2026-11-16'),
					part('rent', '2026-12-01', 10000, '2026-11-15')
				]
			}),
			'rent',
			'2026-12-01'
		)!;
		expect(e.parts.map((p) => p.amount)).toEqual([10000, 15000]);
		expect(e.left).toBe(15000);
	});

	it('parts never count for more than is due: 30000 then 20000 on 40000 leave 0, but all 50000 was paid', () => {
		const e = at(
			walk({
				paidParts: [
					part('rent', '2026-12-01', 30000, '2026-11-15'),
					part('rent', '2026-12-01', 20000, '2026-11-16')
				]
			}),
			'rent',
			'2026-12-01'
		)!;
		expect(e.parts.map((p) => p.amount)).toEqual([30000, 20000]);
		expect(e.partsTotal).toBe(40000);
		expect(e.left).toBe(0);
	});

	it('a part made on the due date or after is not early: not counted', () => {
		const l = walk({
			paidParts: [
				part('rent', '2026-12-01', 20000, '2026-12-01'),
				part('rent', '2026-12-01', 5000, '2026-12-02')
			]
		});
		expect(at(l, 'rent', '2026-12-01')).toBeUndefined();
	});

	it('a whole mark after a part pays the rest, and says how much that was', () => {
		// Gym 3000, part 1000, then the whole mark: the rest paid is 2000.
		const e = at(
			walk({
				paidParts: [part('gym', '2026-11-20', 1000, '2026-11-16')],
				paidMarks: [mark('gym', '2026-11-20', '2026-11-16', '11:00:00Z')]
			}),
			'gym',
			'2026-11-20'
		)!;
		expect(e.settledBy).toBe('mark');
		expect(e.unpaid).toBe(2000);
		expect(e.left).toBe(0);
	});

	it('a whole mark made on the due date is only a label: the part stays, the rest is owed', () => {
		const e = at(
			walk({
				paidParts: [part('gym', '2026-11-20', 1000, '2026-11-16')],
				paidMarks: [mark('gym', '2026-11-20', '2026-11-20')]
			}),
			'gym',
			'2026-11-20'
		)!;
		expect(e.settledBy).toBeNull();
		expect(e.left).toBe(2000);
	});
});

describe('TSK-068ff0 a carry goes to the next payment', () => {
	it('phone Oct 25 asked 5000 paid 2000: 3000 rests in Nov 25, which is 5000 + 3000 = 8000', () => {
		const l = walk({ carryAnswers: [answer('phone', '2026-10-25', 5000, 2000)] });
		const e = at(l, 'phone', '2026-11-25')!;
		expect(e.carriedIn).toBe(3000);
		expect(e.carriedFrom).toBe(d('2026-10-25'));
		expect(e.left).toBe(8000);
		expect(e.rests).toBe(true);
		// The answered one is settled and shows nothing left.
		const answered = at(l, 'phone', '2026-10-25')!;
		expect(answered.settledBy).toBe('answer');
		expect(answered.left).toBe(0);
		expect(answered.carryOut).toBe(3000);
		// The walk stops carrying where it rests: Dec 25 is untouched.
		expect(at(l, 'phone', '2026-12-25')).toBeUndefined();
		expect(l.owedAlone).toEqual([]);
	});

	it('a paid answer carries nothing', () => {
		const l = walk({ carryAnswers: [answer('phone', '2026-10-25', 5000, 5000)] });
		expect(at(l, 'phone', '2026-11-25')).toBeUndefined();
	});

	it('a skipped payment passes the carry on: Nov 25 skipped, the 3000 rests in Dec 25', () => {
		const skip: Override = { itemId: 'phone', originalDate: d('2026-11-25'), action: 'skip' };
		const l = walk({
			overrides: [skip],
			carryAnswers: [answer('phone', '2026-10-25', 5000, 2000)]
		});
		expect(at(l, 'phone', '2026-11-25')).toBeUndefined();
		const e = at(l, 'phone', '2026-12-25')!;
		expect(e.carriedIn).toBe(3000);
		expect(e.left).toBe(8000);
	});

	it('rent Nov 1 not paid (40000): 40000 rests in Dec 1; a part pays the carry first', () => {
		const a = answer('rent', '2026-11-01', 40000, 0);
		// No part: carry 40000 + own 40000 = 80000.
		const none = at(walk({ carryAnswers: [a] }), 'rent', '2026-12-01')!;
		expect(none.carryLeft).toBe(40000);
		expect(none.left).toBe(80000);
		// Part 30000: carry left 10000, own 40000, left 50000.
		const some = at(
			walk({ carryAnswers: [a], paidParts: [part('rent', '2026-12-01', 30000, '2026-11-16')] }),
			'rent',
			'2026-12-01'
		)!;
		expect(some.carryLeft).toBe(10000);
		expect(some.ownLeft).toBe(40000);
		expect(some.left).toBe(50000);
		// Part 50000: carry paid (0), own 40000 - 10000 = 30000, left 30000.
		const more = at(
			walk({ carryAnswers: [a], paidParts: [part('rent', '2026-12-01', 50000, '2026-11-16')] }),
			'rent',
			'2026-12-01'
		)!;
		expect(more.carryLeft).toBe(0);
		expect(more.ownLeft).toBe(30000);
		expect(more.left).toBe(30000);
	});

	it('a whole early mark on the resting payment pays everything: the carry ends', () => {
		const l = walk({
			carryAnswers: [answer('phone', '2026-10-25', 5000, 2000)],
			paidMarks: [mark('phone', '2026-11-25', '2026-11-16')]
		});
		const e = at(l, 'phone', '2026-11-25')!;
		expect(e.settledBy).toBe('mark');
		expect(e.unpaid).toBe(8000);
		expect(e.carryOut).toBe(0);
		expect(at(l, 'phone', '2026-12-25')).toBeUndefined();
	});

	it('an old "did not go out" outranks a mark, so the payment is where the carry rests', () => {
		const l = walk({
			carryAnswers: [answer('phone', '2026-10-25', 5000, 2000)],
			paidMarks: [mark('phone', '2026-11-25', '2026-11-16')],
			missed: new Set(['phone|2026-11-25'])
		});
		expect(at(l, 'phone', '2026-11-25')!.rests).toBe(true);
	});
});

describe('TSK-068ff0 / TSK-08d8cd a carry across two paydays', () => {
	// Phone 5000 on the 25th. Sep 25: asked 5000, paid 2000 -> 3000 carries to Oct 25.
	// Oct 25: due 5000 + 3000 = 8000; asked 8000, not paid (0) -> all 8000 carries to Nov 25.
	// Nov 25: due 5000 + 8000 = 13000.
	const sep = answer('phone', '2026-09-25', 5000, 2000);
	const oct = answer('phone', '2026-10-25', 8000, 0);

	it('not paid twice: Nov 25 shows 5000 + 8000 unpaid from Sep 25 = 13000', () => {
		const l = walk({ carryAnswers: [sep, oct] });
		const e = at(l, 'phone', '2026-11-25')!;
		expect(e.carriedIn).toBe(8000);
		expect(e.carriedFrom).toBe(d('2026-09-25'));
		expect(e.left).toBe(13000);
		expect(at(l, 'phone', '2026-10-25')!.carriedIn).toBe(3000);
	});

	it('then Nov 25 answered paid 13000: the whole chain ends', () => {
		const l = walk({ carryAnswers: [sep, oct, answer('phone', '2026-11-25', 13000, 13000)] });
		expect(at(l, 'phone', '2026-11-25')!.carryOut).toBe(0);
		expect(at(l, 'phone', '2026-12-25')).toBeUndefined();
		expect(l.owedAlone).toEqual([]);
	});

	it('Nov 25 answered paid 5000 when the form asked only its own 5000: 8000 travels on to Dec 25', () => {
		// due 13000 - paid 5000 = 8000 out.
		const l = walk({ carryAnswers: [sep, oct, answer('phone', '2026-11-25', 5000, 5000)] });
		const e = at(l, 'phone', '2026-12-25')!;
		expect(e.carriedIn).toBe(8000);
		expect(e.carriedFrom).toBe(d('2026-09-25'));
		expect(e.left).toBe(13000);
	});

	it('Nov 25 answered not paid, asked 13000: all 13000 carries to Dec 25, 18000 due', () => {
		const l = walk({ carryAnswers: [sep, oct, answer('phone', '2026-11-25', 13000, 0)] });
		const e = at(l, 'phone', '2026-12-25')!;
		expect(e.carriedIn).toBe(13000);
		expect(e.left).toBe(18000);
	});

	it('the older date is kept while the older carry is unpaid, and moves up once it is paid', () => {
		// Nov 25 due 13000, paid 9000: the carry (8000) is paid first, so 4000 unpaid is Nov 25's own.
		const l = walk({ carryAnswers: [sep, oct, answer('phone', '2026-11-25', 13000, 9000)] });
		const e = at(l, 'phone', '2026-12-25')!;
		expect(e.carriedIn).toBe(4000);
		expect(e.carriedFrom).toBe(d('2026-11-25'));
		// Paid 4000 only: carry 8000 - 4000 = 4000 still the old one, own 5000 unpaid on top: 9000.
		const m = walk({ carryAnswers: [sep, oct, answer('phone', '2026-11-25', 13000, 4000)] });
		const f = at(m, 'phone', '2026-12-25')!;
		expect(f.carriedIn).toBe(9000);
		expect(f.carriedFrom).toBe(d('2026-09-25'));
	});
});

describe('TSK-d69f36 no next payment', () => {
	it('gym ending Nov 10, Oct 20 asked 3000 paid 0: 3000 is owed alone from Oct 20', () => {
		const gymEnded: Item[] = earlyItems.map((i) =>
			i.id === 'gym' ? { ...i, endsOn: d('2026-11-10') } : i
		);
		const l = walk({ items: gymEnded, carryAnswers: [answer('gym', '2026-10-20', 3000, 0)] });
		expect(l.owedAlone).toMatchObject([
			{ itemId: 'gym', name: 'Gym', amount: 3000, from: d('2026-10-20') }
		]);
	});

	it('a yearly bill carries into next year: Dec 20 2026 paid 10000 of 60000 leaves 50000 for Dec 20 2027', () => {
		const l = ledger({
			items: earlyItems,
			overrides: [],
			today: d('2026-12-21'),
			carryAnswers: [answer('insurance', '2026-12-20', 60000, 10000)]
		});
		expect(at(l, 'insurance', '2027-12-20')!.carriedIn).toBe(50000);
		expect(l.owedAlone).toEqual([]);
	});

	it('an answer on a payment that ended with no later date: owed alone even when it is the last', () => {
		const ended: Item[] = earlyItems.map((i) =>
			i.id === 'rent' ? { ...i, endsOn: d('2026-11-01') } : i
		);
		const l = walk({ items: ended, carryAnswers: [answer('rent', '2026-11-01', 40000, 15000)] });
		expect(l.owedAlone.map((o) => [o.itemId, o.amount])).toEqual([['rent', minor(25000)]]);
	});

	it('income is never walked', () => {
		const l = walk({ carryAnswers: [answer('pay', '2026-11-13', 100000, 0)] });
		expect(l.entries.size).toBe(0);
		expect(l.owedAlone).toEqual([]);
	});
});

describe('TSK-d69f36 an answer whose payment vanished still stands', () => {
	const skipOct: Override = { itemId: 'phone', originalDate: d('2026-10-25'), action: 'skip' };

	it('phone Oct 25 asked 5000 paid 2000, then Oct 25 skipped: 3000 still rests in Nov 25 (8000)', () => {
		const l = walk({
			overrides: [skipOct],
			carryAnswers: [answer('phone', '2026-10-25', 5000, 2000)]
		});
		const e = at(l, 'phone', '2026-11-25')!;
		expect(e.carriedIn).toBe(3000);
		expect(e.carriedFrom).toBe(d('2026-10-25'));
		expect(e.left).toBe(8000);
	});

	it('an answer asked with a carry: Sep 25 leaves 3000, vanished Oct 25 asked 8000 paid 0 -> 8000 into Nov 25', () => {
		// The vanished payment is due max(8000, 3000) = 8000, nothing paid: 8000 goes on.
		const l = walk({
			overrides: [skipOct],
			carryAnswers: [
				answer('phone', '2026-09-25', 5000, 2000),
				answer('phone', '2026-10-25', 8000, 0)
			]
		});
		expect(at(l, 'phone', '2026-11-25')!.carriedIn).toBe(8000);
	});

	it('a vanished answer asked less than the carry in is due the carry: max(3000, 5000) - 1000 = 4000 goes on', () => {
		// Sep 25: 5000 due, none paid: 5000 carries. Oct 25 (skipped) asked 3000 paid 1000.
		const l = walk({
			overrides: [skipOct],
			carryAnswers: [
				answer('phone', '2026-09-25', 5000, 0),
				answer('phone', '2026-10-25', 3000, 1000)
			]
		});
		expect(at(l, 'phone', '2026-11-25')!.carriedIn).toBe(4000);
	});

	it('with no payment after it, it is owed alone', () => {
		const ended: Item[] = earlyItems.map((i) =>
			i.id === 'gym' ? { ...i, endsOn: d('2026-10-10') } : i
		);
		const l = walk({ items: ended, carryAnswers: [answer('gym', '2026-10-20', 3000, 0)] });
		expect(l.owedAlone).toMatchObject([
			{ itemId: 'gym', name: 'Gym', amount: 3000, from: d('2026-10-20') }
		]);
	});
});

describe("TSK-068ff0 the owner's own example: a 15000 bill, 7500 paid early", () => {
	// A card bill of 15000 on the 22nd (Nov 22, Dec 22), started Sep 4. A part of 7500 paid Nov 16.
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

	it('shows 7500 left of 15000', () => {
		const e = at(walk({ items, paidParts: [half] }), 'card', '2026-11-22')!;
		expect(e.left).toBe(7500);
	});

	it('the rest answered paid: nothing carries into Dec 22', () => {
		// 15000 - 7500 (part) - 7500 (paid) = 0.
		const l = walk({
			items,
			paidParts: [half],
			carryAnswers: [answer('card', '2026-11-22', 7500, 7500)]
		});
		expect(at(l, 'card', '2026-11-22')!.carryOut).toBe(0);
		expect(at(l, 'card', '2026-12-22')).toBeUndefined();
	});

	it('the rest answered not paid (asked 7500, paid 0): Dec 22 shows 15000 + 7500, 22500 due', () => {
		// 15000 - 7500 (part) - 0 = 7500 carries.
		const l = walk({
			items,
			paidParts: [half],
			carryAnswers: [answer('card', '2026-11-22', 7500, 0)]
		});
		const e = at(l, 'card', '2026-12-22')!;
		expect(e.carriedIn).toBe(7500);
		expect(e.carriedFrom).toBe(d('2026-11-22'));
		expect(e.left).toBe(22500);
		expect(e.occurrence.amount).toBe(15000);
	});

	it('the older date moves up once parts and the answer pay the older carry', () => {
		// Phone: Sep 25 leaves 3000 into Oct 25 (due 8000); a part of 3000 pays that carry; answered
		// not paid: 8000 - 3000 - 0 = 5000 carries, all of it Oct 25's own, so it is "from Oct 25".
		const l = walk({
			paidParts: [part('phone', '2026-10-25', 3000, '2026-10-20')],
			carryAnswers: [
				answer('phone', '2026-09-25', 5000, 2000),
				answer('phone', '2026-10-25', 5000, 0)
			]
		});
		const e = at(l, 'phone', '2026-11-25')!;
		expect(e.carriedIn).toBe(5000);
		expect(e.carriedFrom).toBe(d('2026-10-25'));
	});
});

describe('TSK-068ff0 a whole mark made before the carry was created does not pay it', () => {
	it('phone Nov 25 marked Nov 10, Oct 25 answered Nov 13 (3000 carries): the mark pays 5000 only', () => {
		const l = walk({
			paidMarks: [mark('phone', '2026-11-25', '2026-11-10')],
			carryAnswers: [answer('phone', '2026-10-25', 5000, 2000, '2026-11-13T12:00:00.000Z')]
		});
		const e = at(l, 'phone', '2026-11-25')!;
		expect(e.settledBy).toBe('mark');
		expect(e.markPays).toBe(5000);
		expect(e.carryApart).toBe(true);
		expect(e.left).toBe(3000);
		expect(e.rests).toBe(true);
	});
});

describe('TSK-d69f36 parts on a payment that vanished', () => {
	// Phone Oct 25 asked 5000 paid 2000: 3000 carries into Nov 25, which is then skipped.
	const skipNov: Override = { itemId: 'phone', originalDate: d('2026-11-25'), action: 'skip' };
	const oct = answer('phone', '2026-10-25', 5000, 2000);

	it('a part of 4000 on the vanished Nov 25 pays the 3000 carry: nothing reaches Dec 25', () => {
		const l = walk({
			overrides: [skipNov],
			carryAnswers: [oct],
			paidParts: [part('phone', '2026-11-25', 4000, '2026-11-16')]
		});
		expect(at(l, 'phone', '2026-12-25')).toBeUndefined();
		expect(at(l, 'phone', '2026-11-25')!.parts.map((p) => p.amount)).toEqual([4000]);
		expect(l.owedAlone).toEqual([]);
	});

	it('a part of 2000 leaves 3000 - 2000 = 1000 for Dec 25', () => {
		const l = walk({
			overrides: [skipNov],
			carryAnswers: [oct],
			paidParts: [part('phone', '2026-11-25', 2000, '2026-11-16')]
		});
		const e = at(l, 'phone', '2026-12-25')!;
		expect(e.carriedIn).toBe(1000);
		expect(e.carriedFrom).toBe(d('2026-10-25'));
	});
});

describe('TSK-068ff0 parts before and after the answer that made the carry', () => {
	const a = answer('phone', '2026-10-25', 5000, 2000, '2026-11-13T12:00:00.000Z');

	it('a part made before the answer pays own: 5000 - 4000 = 1000 own, 3000 carry left', () => {
		const e = at(
			walk({
				carryAnswers: [a],
				paidParts: [part('phone', '2026-11-25', 4000, '2026-11-10')],
				paidMarks: [mark('phone', '2026-11-25', '2026-11-11')]
			}),
			'phone',
			'2026-11-25'
		)!;
		expect(e.carryApart).toBe(true);
		expect(e.markPays).toBe(1000);
		expect(e.carryLeft).toBe(3000);
		expect(e.left).toBe(3000);
	});

	it('a part made after the answer pays the carry first: 3000 carry - 2000 = 1000, own 5000', () => {
		const e = at(
			walk({
				carryAnswers: [a],
				paidParts: [part('phone', '2026-11-25', 2000, '2026-11-14')]
			}),
			'phone',
			'2026-11-25'
		)!;
		expect(e.carryLeft).toBe(1000);
		expect(e.ownLeft).toBe(5000);
	});

	it('instants, not strings: 12:00:00Z is the same moment as 12:00:00.000Z, so it is not before', () => {
		const e = at(
			walk({
				carryAnswers: [a],
				paidParts: [part('phone', '2026-11-25', 2000, '2026-11-13', '12:00:00Z')]
			}),
			'phone',
			'2026-11-25'
		)!;
		// Not before the answer: it pays the carry first.
		expect(e.carryLeft).toBe(1000);
	});
});

describe('TSK-d69f36 an answered payment that had a part and then vanished', () => {
	const part2000 = part('phone', '2026-10-25', 2000, '2026-10-20');
	const skipOct: Override = { itemId: 'phone', originalDate: d('2026-10-25'), action: 'skip' };

	it('asked 3000 after a 2000 part, paid 0, Oct 25 skipped: 3000 carries into Nov 25 (not 1000)', () => {
		// Due = asked 3000 + part 2000 = 5000; carry out 5000 - 2000 - 0 = 3000.
		const l = walk({
			overrides: [skipOct],
			paidParts: [part2000],
			carryAnswers: [answer('phone', '2026-10-25', 3000, 0, '2026-10-30T12:00:00Z')]
		});
		expect(at(l, 'phone', '2026-11-25')!.carriedIn).toBe(3000);
	});

	it('with phone ended Oct 24: 3000 is owed alone', () => {
		const ended: Item[] = earlyItems.map((i) =>
			i.id === 'phone' ? { ...i, endsOn: d('2026-10-24') } : i
		);
		const l = walk({
			items: ended,
			paidParts: [part2000],
			carryAnswers: [answer('phone', '2026-10-25', 3000, 0, '2026-10-30T12:00:00Z')]
		});
		expect(l.owedAlone.map((o) => o.amount)).toEqual([3000]);
	});
});

describe('TSK-068ff0 where a carry came from, so a later answer can settle it', () => {
	it('a chain: the source is the latest answer, Oct 25 (not Sep 25)', () => {
		const sep = answer('phone', '2026-09-25', 5000, 2000, '2026-09-26T12:00:00Z');
		const oct = answer('phone', '2026-10-25', 8000, 0, '2026-10-26T12:00:00Z');
		const e = at(walk({ carryAnswers: [sep, oct] }), 'phone', '2026-11-25')!;
		expect(e.carrySource).toEqual({
			itemId: 'phone',
			originalDate: d('2026-10-25'),
			answeredAt: '2026-10-26T12:00:00Z',
			asked: 8000,
			paid: 0
		});
		expect(e.carriedFrom).toBe(d('2026-09-25'));
		// Oct 25 itself had Sep 25's carry in, so its source is the Sep 25 answer.
		expect(at(walk({ carryAnswers: [sep, oct] }), 'phone', '2026-10-25')!.carrySource).toEqual({
			itemId: 'phone',
			originalDate: d('2026-09-25'),
			answeredAt: '2026-09-26T12:00:00Z',
			asked: 5000,
			paid: 2000
		});
	});

	it('a vanished answer is a source: Oct 25 skipped after its answer, Nov 25 has it as source', () => {
		const skipOct: Override = { itemId: 'phone', originalDate: d('2026-10-25'), action: 'skip' };
		const e = at(
			walk({
				overrides: [skipOct],
				carryAnswers: [answer('phone', '2026-10-25', 5000, 2000, '2026-10-26T12:00:00Z')]
			}),
			'phone',
			'2026-11-25'
		)!;
		expect(e.carrySource).toEqual({
			itemId: 'phone',
			originalDate: d('2026-10-25'),
			answeredAt: '2026-10-26T12:00:00Z',
			asked: 5000,
			paid: 2000
		});
	});

	it('owed alone: the source is the last answer that carried it', () => {
		const ended: Item[] = earlyItems.map((i) =>
			i.id === 'gym' ? { ...i, endsOn: d('2026-11-10') } : i
		);
		const l = walk({
			items: ended,
			carryAnswers: [answer('gym', '2026-10-20', 3000, 0, '2026-10-25T12:00:00Z')]
		});
		expect(l.owedAlone[0].source).toEqual({
			itemId: 'gym',
			originalDate: d('2026-10-20'),
			answeredAt: '2026-10-25T12:00:00Z',
			asked: 3000,
			paid: 0
		});
	});
});

describe('TSK-068ff0 answering the source payment again settles a held carry', () => {
	// Oct 25 asked 5000, paid 2000: 3000 carries into Nov 25. A later update answers Oct 25 again
	// with the same asked and paid = the old paid plus what is paid now.
	const carried = (paid: number) =>
		at(
			walk({ carryAnswers: [answer('phone', '2026-10-25', 5000, paid, '2026-11-20T12:00:00Z')] }),
			'phone',
			'2026-11-25'
		)?.carriedIn ?? 0;

	it('paid 2000 leaves 3000; re-answered paid 3000 leaves 2000; paid 5000 leaves 0', () => {
		expect(carried(2000)).toBe(3000);
		expect(carried(3000)).toBe(2000);
		expect(carried(5000)).toBe(0);
	});
});
