/*
 * TSK-5e46a7, TSK-65328f, TSK-43afce: "I got my pay early" on the payday update's first page moves the
 * main pay's next payment to today, in all three pay rhythms. Today is Tue Nov 10 2026, not a payday
 * in any of them:
 *   every 14 days from Fri Jan 9: Oct 30, Nov 13, Nov 27;
 *   twice a month, the 15th and the last day: Oct 31, Nov 15, Nov 30;
 *   monthly on the 25th: Oct 25, Nov 25, Dec 25.
 */
import { describe, expect, it } from 'vitest';
import { parseCalDate as d, type CalDate } from '#lib/domain/dates.ts';
import { minor } from '#lib/domain/money.ts';
import { nextPayday, paydays } from '#lib/domain/periods.ts';
import { expand, type Rule } from '#lib/domain/schedule.ts';
import { dateText } from '#lib/format.ts';
import { checkIn, owner } from '#lib/server/db/schema.ts';
import { freshDb } from '#lib/server/db/testing.ts';
import { startCheckIn } from './checkin.ts';
import { presentCheckIn } from './checkinView.ts';
import { PAY_EARLY_REFUSED, payCameEarly } from './payCameEarly.ts';
import { buildPlan } from './planView.ts';
import { setPayEnd } from './rhythm.ts';
import {
	addItem,
	listItems,
	listOverrides,
	removeOverride,
	setBalance,
	setOverride
} from './store.ts';

const NOW = new Date('2026-11-10T12:00:00Z');
const TODAY = d('2026-11-10');

const RHYTHMS: { name: string; rule: Rule; next: CalDate; after: CalDate }[] = [
	{
		name: 'every 14 days',
		rule: { kind: 'every14', anchor: d('2026-01-09') },
		next: d('2026-11-13'),
		after: d('2026-11-27')
	},
	{
		name: 'twice a month',
		rule: { kind: 'twiceMonthly', day: 15, day2: 31 },
		next: d('2026-11-15'),
		after: d('2026-11-30')
	},
	{
		name: 'monthly',
		rule: { kind: 'monthly', day: 25 },
		next: d('2026-11-25'),
		after: d('2026-12-25')
	}
];

/** A pay of 1,000.00 in the rhythm, one bill, and a balance read on Nov 1. */
async function household(rule: Rule) {
	const db = await freshDb();
	await db.insert(owner).values({ id: 1 });
	const pay = await addItem(
		db,
		1,
		{ kind: 'income', name: 'Pay', amount: minor(100000), rule, startsOn: d('2026-01-01') },
		{ main: true }
	);
	await addItem(db, 1, {
		kind: 'bill',
		name: 'Rent',
		amount: minor(40000),
		rule: { kind: 'monthly', day: 28 },
		startsOn: d('2026-01-01')
	});
	await setBalance(db, 1, minor(50000), d('2026-11-01'), new Date('2026-11-01T09:00:00Z'));
	return { db, payId: Number(pay.id) };
}
type Db = Awaited<ReturnType<typeof household>>['db'];

async function payPlan(db: Db) {
	const items = await listItems(db, 1);
	return { items, overrides: await listOverrides(db, 1, items) };
}
async function start(db: Db) {
	const view = await presentCheckIn(db, 1, NOW);
	if (view?.step !== 'start') throw new Error(`not the first page: ${view?.step}`);
	return view;
}

describe.each(RHYTHMS)('TSK-5e46a7 TSK-43afce paid $name', ({ rule, next, after }) => {
	it('the first page offers the next pay, with its day and amount, and the payday that stays', async () => {
		const { db } = await household(rule);
		const view = await start(db);
		expect(view.payday).toBe(false);
		// Only this pay moves (the owner, 2026-12-07): the page names the payday after it, unchanged.
		expect(view.earlyPay).toEqual({
			date: dateText(next),
			amount: expect.stringContaining('1,000.00'),
			after: dateText(after)
		});
	});

	it('one tap moves it to today: today is payday, and the next one is the one after', async () => {
		const { db, payId } = await household(rule);
		expect(await payCameEarly(db, 1, NOW)).toEqual({
			ok: true,
			moved: [{ itemId: String(payId), originalDate: next }]
		});
		const { items, overrides } = await payPlan(db);
		expect(overrides).toEqual([
			expect.objectContaining({
				itemId: String(payId),
				originalDate: next,
				action: 'change',
				date: TODAY
			})
		]);
		expect(paydays(items, overrides, TODAY, TODAY)).toEqual([TODAY]);
		expect(nextPayday(items, overrides, TODAY)).toBe(after);

		// The first page says today is payday, and offers nothing more.
		const view = await start(db);
		expect(view.payday).toBe(true);
		expect(view.earlyPay).toBeNull();

		// The Plan counts from today: no "This paycheck" card, and today's paycheck first.
		const plan = await buildPlan(db, 1, NOW);
		if (plan.state !== 'ready') throw new Error(plan.state);
		expect(plan.current).toBeNull();
		expect(plan.paychecks[0].iso).toBe(TODAY);
	});

	it('the payday update expects that pay, filled in', async () => {
		const { db } = await household(rule);
		await payCameEarly(db, 1, NOW);
		await startCheckIn(db, 1, NOW);
		const view = await presentCheckIn(db, 1, NOW);
		if (view?.step !== 'pay') throw new Error(`not the pay step: ${view?.step}`);
		expect(view.scheduled).toContain('1,000.00');
	});

	it("Undo on the pay's page puts it back on its own day", async () => {
		const { db, payId } = await household(rule);
		await payCameEarly(db, 1, NOW);
		expect(await removeOverride(db, 1, payId, next)).toEqual({ ok: true, removed: true });
		const { items, overrides } = await payPlan(db);
		expect(paydays(items, overrides, TODAY, TODAY)).toEqual([]);
		expect(nextPayday(items, overrides, TODAY)).toBe(next);
		expect((await start(db)).earlyPay?.date).toBe(dateText(next));
	});
});

describe('TSK-5e46a7 a payment already changed keeps its amount, and only the main pay moves', () => {
	it('a changed amount moves with it', async () => {
		const { db, payId } = await household(RHYTHMS[0].rule);
		await setOverride(db, 1, payId, {
			action: 'change',
			originalDate: d('2026-11-13'),
			amount: minor(120000)
		});
		await payCameEarly(db, 1, NOW);
		const { overrides } = await payPlan(db);
		expect(overrides).toEqual([
			expect.objectContaining({ originalDate: '2026-11-13', date: TODAY, amount: 120000 })
		]);
	});

	it('other pay on the same day keeps its date', async () => {
		const { db } = await household(RHYTHMS[0].rule);
		const side = await addItem(db, 1, {
			kind: 'income',
			name: 'Side job',
			amount: minor(20000),
			rule: { kind: 'every14', anchor: d('2026-01-09') },
			startsOn: d('2026-01-01')
		});
		await payCameEarly(db, 1, NOW);
		const { items, overrides } = await payPlan(db);
		const sideDates = expand(
			items.filter((i) => i.id === side.id),
			overrides,
			TODAY,
			d('2026-11-14')
		).map((o) => o.date);
		expect(sideDates).toEqual(['2026-11-13']);
	});
});

describe('TSK-65328f it is refused in plain words, changing nothing', () => {
	it('while a payday update is half done', async () => {
		const { db } = await household(RHYTHMS[0].rule);
		await db.insert(checkIn).values({ ownerId: 1, startedAt: NOW.toISOString(), asOf: TODAY });
		expect(await payCameEarly(db, 1, NOW)).toEqual({ ok: false, message: PAY_EARLY_REFUSED.open });
		expect((await payPlan(db)).overrides).toEqual([]);
	});

	it('on payday, where it is not offered either', async () => {
		const { db } = await household(RHYTHMS[0].rule);
		const payday = new Date('2026-11-13T12:00:00Z');
		expect(await payCameEarly(db, 1, payday)).toEqual({
			ok: false,
			message: PAY_EARLY_REFUSED.payday
		});
		const view = await presentCheckIn(db, 1, payday);
		expect(view?.step === 'start' && view.earlyPay).toBeNull();
		expect((await payPlan(db)).overrides).toEqual([]);
	});

	it('with no pay coming: the pay ended on its last payday, Oct 25', async () => {
		const { db, payId } = await household(RHYTHMS[2].rule);
		expect(await setPayEnd(db, 1, payId, d('2026-10-25'))).toEqual({ ok: true });
		expect(await payCameEarly(db, 1, NOW)).toEqual({ ok: false, message: PAY_EARLY_REFUSED.none });
		expect((await payPlan(db)).overrides).toEqual([]);
	});
});
