/*
 * TSK-e9de2d, TSK-7eb20f: a payment paid early from somewhere else than the account (cash, another
 * account, a wallet; ADR-0020, amended 2026-12-07). Household in fixture.early.ts. Today Nov 16,
 * balance 200000 read Nov 14 (09:00 UTC), next payday Nov 27.
 *   Reserved after Nov 14 up to Nov 27: gym Nov 20 3000, phone Nov 25 5000 = 8000. Rent (Dec 1) is
 *   beyond the next payday.
 *   Held: 6 paydays (Sep 4 .. Nov 13) of 7500 = 45000.
 *   Base number: 200000 - 45000 - 8000 = 147000.
 */
import { describe, expect, it } from 'vitest';
import { expectedBalance, paymentsSince } from './checkin.ts';
import { parseCalDate as d } from './dates.ts';
import { minor } from './money.ts';
import { safeToSpend, type SafeToSpendInput } from './safeToSpend.ts';
import type { PaidMark, PaidPart } from './schedule.ts';
import { earlyItems, mark } from './fixture.early.ts';
import { part } from './fixture.carry.ts';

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
const away = (m: PaidMark): PaidMark => ({ ...m, elsewhere: true });
const awayPart = (p: PaidPart): PaidPart => ({ ...p, elsewhere: true });

describe('TSK-e9de2d a whole payment held now, paid from somewhere else, raises the number', () => {
	it('from the account the number stays; from somewhere else it rises by what was paid', () => {
		const gym = mark('gym', '2026-11-20', '2026-11-16');
		const fromAccount = run({ paidMarks: [gym] });
		const fromElsewhere = run({ paidMarks: [away(gym)] });
		expect(fromAccount.amount).toBe(147000);
		// No longer reserved, and nothing off: 200000 - 45000 - 5000 = 150000.
		expect(fromElsewhere.reserved.map((o) => o.amount)).toEqual([5000]);
		expect(fromElsewhere.paidEarlyOff).toBe(0);
		expect(fromElsewhere.amount).toBe(150000);
		expect(fromElsewhere.paidEarly).toHaveLength(1);
	});

	it('"short by" shrinks by the same', () => {
		// Balance 45000: 45000 - 45000 - 8000 = -8000, short 8000. The gym from somewhere else: 5000.
		const gym = mark('gym', '2026-11-20', '2026-11-16');
		const low = { balance: minor(45000) };
		expect(run({ ...low, paidMarks: [gym] }).shortfall?.short).toBe(8000);
		const r = run({ ...low, paidMarks: [away(gym)] });
		expect(r.amount).toBe(-5000);
		expect(r.shortfall?.short).toBe(5000);
	});
});

describe('TSK-e9de2d a whole payment after the next payday, from somewhere else, leaves the number', () => {
	it('from the account it comes off; from somewhere else nothing comes off', () => {
		const rent = mark('rent', '2026-12-01', '2026-11-16');
		expect(run({ paidMarks: [rent] }).amount).toBe(107000);
		const r = run({ paidMarks: [away(rent)] });
		expect(r.paidEarlyOff).toBe(0);
		expect(r.amount).toBe(147000);
		expect(r.paidEarly.map((e) => e.elsewhere)).toEqual([true]);
	});

	it('a mark without the choice reads as from the account, as every mark made before it', () => {
		const rent = mark('rent', '2026-12-01', '2026-11-16');
		expect(run({ paidMarks: [{ ...rent, elsewhere: false }] })).toEqual(run({ paidMarks: [rent] }));
	});
});

describe('TSK-e9de2d a part from somewhere else never comes off the number', () => {
	it('a part of a bill held now raises the number by the part', () => {
		const p = part('gym', '2026-11-20', 1000, '2026-11-16');
		expect(run({ paidParts: [p] }).amount).toBe(147000);
		const r = run({ paidParts: [awayPart(p)] });
		expect(r.reserved.map((o) => o.amount)).toEqual([2000, 5000]);
		expect(r.amount).toBe(148000);
	});

	it('a part of a bill after the next payday leaves the number', () => {
		const p = part('rent', '2026-12-01', 20000, '2026-11-16');
		expect(run({ paidParts: [p] }).amount).toBe(127000);
		expect(run({ paidParts: [awayPart(p)] }).amount).toBe(147000);
	});
});

/*
 * The payday update of (Nov 13, Nov 27]: last balance 150000 true Nov 13, pay landed 100000. Gym Nov
 * 20 3000 and phone Nov 25 5000 are due in it. No marks: 150000 + 100000 - 8000 = 242000.
 */
const SINCE = d('2026-11-13');
function update(over: Partial<Parameters<typeof paymentsSince>[0]> = {}) {
	const r = paymentsSince({
		items: earlyItems,
		overrides: [],
		since: SINCE,
		today: d('2026-11-27'),
		...over
	});
	const balance = expectedBalance({
		base: { amount: minor(150000), asOf: SINCE },
		payLanded: minor(100000),
		paid: [...r.asked, ...r.subtracted]
	});
	return { ...r, balance };
}

describe('TSK-e9de2d the payday update does not expect money paid from somewhere else to have left', () => {
	it('a bill due in the window: shown as paid, not asked, not subtracted', () => {
		expect(update({ marks: [mark('gym', '2026-11-20', '2026-11-17')] }).balance).toBe(242000);
		const r = update({ marks: [away(mark('gym', '2026-11-20', '2026-11-17'))] });
		expect(r.asked.map((o) => o.itemId)).toEqual(['phone']);
		expect(r.paidEarly).toEqual([
			{
				occurrence: expect.objectContaining({ itemId: 'gym', amount: 3000 }),
				paidOn: d('2026-11-17'),
				inWindow: true,
				subtract: false,
				elsewhere: true
			}
		]);
		// The gym's 3000 is still in the account: 245000.
		expect(r.balance).toBe(245000);
	});

	it('a bill due after the window: not a line of this update, and nothing subtracted', () => {
		expect(update({ marks: [mark('rent', '2026-12-01', '2026-11-18')] }).balance).toBe(202000);
		const r = update({ marks: [away(mark('rent', '2026-12-01', '2026-11-18'))] });
		expect(r.paidEarly).toEqual([]);
		expect(r.balance).toBe(242000);
	});

	it('a part in the window: listed, not subtracted, and what is left is asked', () => {
		const r = update({ paidParts: [awayPart(part('phone', '2026-11-25', 2000, '2026-11-17'))] });
		expect(r.parts.map((l) => [l.subtract, l.elsewhere])).toEqual([[false, true]]);
		expect(r.asked.map((o) => [o.itemId, o.amount])).toEqual([
			['gym', 3000],
			['phone', 3000]
		]);
		// 150000 + 100000 - 3000 - 3000: the part's 2000 never left the account.
		expect(r.balance).toBe(244000);
	});
});
