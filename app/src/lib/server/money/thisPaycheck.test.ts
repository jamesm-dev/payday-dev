/*
 * "This paycheck" on the Plan: on a day that is not payday, the pay already received and what it still
 * pays after today, up to and including the next payday, so a bill paid early on Home shows paid there
 * too. Fixture household (ids: pay 1, rent 2, phone 3, card 4), paid every 14 days on Fridays: Oct 16
 * and Oct 30 are paydays. The credit card minimum, 60.00, is due Oct 28, between them.
 */
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { parseCalDate as d } from '#lib/domain/dates.ts';
import { minor } from '#lib/domain/money.ts';
import { owner } from '#lib/server/db/schema.ts';
import { freshDb } from '#lib/server/db/testing.ts';
import PaycheckCard from '#lib/plan/PaycheckCard.svelte';
import { buildHome } from './home.ts';
import { payEarly } from './homeMark.ts';
import { buildPlan } from './planView.ts';
import { seedHousehold } from './seed.ts';
import { setBalance } from './store.ts';

const PAYDAY = new Date('2026-10-16T16:00:00Z');
const TUESDAY = new Date('2026-10-20T16:00:00Z');
const CARD = '4';

async function household() {
	const db = await freshDb();
	await db.insert(owner).values({ id: 1 });
	await seedHousehold(db, { production: false, now: PAYDAY, loans: false });
	await setBalance(db, 1, minor(150000), d('2026-10-16'), new Date('2026-10-16T09:00:00Z'));
	return db;
}
type Db = Awaited<ReturnType<typeof household>>;

async function plan(db: Db, now: Date) {
	const page = await buildPlan(db, 1, now);
	if (page.state !== 'ready') throw new Error('no plan');
	return page;
}

const payCard = (db: Db, amount: string, now = TUESDAY) =>
	payEarly(
		db,
		1,
		{ itemId: CARD, originalDate: '2026-10-28', paid: 'yes', amount, shownLeft: '6000' },
		now,
		{ window: true }
	);

describe('TSK-d525c4 on a day that is not payday, the Plan opens with "This paycheck"', () => {
	it('lists the payments after today up to and including the next payday, the ones Home holds', async () => {
		const db = await household();
		const page = await plan(db, TUESDAY);
		const current = page.current!;
		expect(current.iso).toBe('2026-10-16');
		expect(page.paychecks[0].iso).toBe('2026-10-30');
		const card = current.covers.find((c) => c.itemId === CARD)!;
		expect(card.date).toContain('Oct 28');
		expect(card.canPay).toBe(true);
		expect(card.heldNow).toBe(true);

		// The same payments as Home's "Already spoken for".
		const home = await buildHome(db, 1, TUESDAY);
		if (home.state !== 'ready') throw new Error(home.state);
		expect(current.covers.map((c) => c.name).sort()).toEqual(
			home.reserved.map((r) => r.name).sort()
		);
	});

	it('leaves out a payment already due by today', async () => {
		const db = await household();
		const page = await plan(db, new Date('2026-10-29T16:00:00Z'));
		expect(page.current?.iso).toBe('2026-10-16');
		expect(page.current?.covers.some((c) => c.itemId === CARD)).toBe(false);
	});

	it('the card reads "This paycheck", with checks, and has no set-asides, foot or downloads', async () => {
		const db = await household();
		const current = (await plan(db, TUESDAY)).current!;
		const html = render(PaycheckCard, {
			props: { paycheck: current, current: true, marking: true }
		}).body;
		expect(html).toContain('data-testid="this-paycheck"');
		expect(html).toContain('This paycheck');
		expect(html).toContain('Still to pay from it, up to and including');
		expect(html).toMatch(/<svg class="check due"/);
		expect(html).toContain(`name="pay" value="${CARD}~2026-10-28"`);
		expect(html).not.toContain('data-testid="left"');
		expect(html).not.toContain('data-testid="set-asides"');
		expect(html).not.toContain('data-testid="downloads"');
	});
});

describe('TSK-f4f757 a payment paid early on Home shows paid on "This paycheck"', () => {
	it('the whole of it: paid early, with Undo, and no Paid early button', async () => {
		const db = await household();
		expect((await payCard(db, '60')).ok).toBe(true);
		const card = (await plan(db, TUESDAY)).current!.covers.find((c) => c.itemId === CARD)!;
		expect(card.paidEarly).toBe(true);
		expect(card.canPay).toBe(false);
		const html = render(PaycheckCard, {
			props: { paycheck: (await plan(db, TUESDAY)).current!, current: true, marking: true }
		}).body;
		expect(html).toMatch(/<svg class="check paid"/);
		expect(html).toContain('Paid early on');
		expect(html).toContain('Undo paid early: Credit card minimum');
	});

	it('part of it: what is left, the part with Take off, and a grey check', async () => {
		const db = await household();
		expect((await payCard(db, '25')).ok).toBe(true);
		const current = (await plan(db, TUESDAY)).current!;
		const card = current.covers.find((c) => c.itemId === CARD)!;
		expect(card.note).toBe('$35.00 left of $60.00');
		expect(card.parts).toHaveLength(1);
		const html = render(PaycheckCard, {
			props: { paycheck: current, current: true, marking: true }
		}).body;
		expect(html).toMatch(/<svg class="check part"/);
		expect(html).toContain('action="?/takeOff"');
	});
});

describe('TSK-e1b30a on payday there is no extra card, and the six paychecks are unchanged', () => {
	it("the first paycheck is today's, and nothing else moves", async () => {
		const db = await household();
		const page = await plan(db, PAYDAY);
		expect(page.current).toBeNull();
		expect(page.paychecks).toHaveLength(6);
		expect(page.paychecks[0].iso).toBe('2026-10-16');
		expect(page.paychecks[0].isToday).toBe(true);
	});

	it('on another day the six paychecks are the next six, as before', async () => {
		const db = await household();
		const page = await plan(db, TUESDAY);
		expect(page.paychecks.map((p) => p.iso)).toEqual([
			'2026-10-30',
			'2026-11-13',
			'2026-11-27',
			'2026-12-11',
			'2026-12-25',
			'2027-01-08'
		]);
	});
});
