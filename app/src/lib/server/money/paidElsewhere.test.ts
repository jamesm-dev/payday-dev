/*
 * TSK-41fb6d, TSK-e9de2d, TSK-f91355, TSK-7eb20f: "Paid from" in the Paid early box, through the server
 * (ADR-0020, amended 2026-12-07). Fixture household (ids: pay 1, rent 2, phone 3, card 4), paid every
 * 14 days on Fridays: Oct 16 and Oct 30 are paydays. On Tuesday Oct 20 the credit card minimum, 60.00
 * due Oct 28, is held back from the number; the card's next one, Nov 28, is after the next payday.
 */
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { parseCalDate as d } from '#lib/domain/dates.ts';
import { minor } from '#lib/domain/money.ts';
import { owner } from '#lib/server/db/schema.ts';
import { freshDb } from '#lib/server/db/testing.ts';
import PaycheckCard from '#lib/plan/PaycheckCard.svelte';
import PayBox from '#lib/ui/PayEarlyBox.svelte';
import { buildHome, computeSafe } from './home.ts';
import { payEarly } from './homeMark.ts';
import { buildPlan } from './planView.ts';
import { seedHousehold } from './seed.ts';
import { listPaidParts, loadPlan, setBalance, standingPaidMarks } from './store.ts';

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

async function number(db: Db) {
	const c = await computeSafe(db, 1, TUESDAY);
	if (c.state !== 'ready') throw new Error(c.state);
	return c.result;
}
async function home(db: Db) {
	const view = await buildHome(db, 1, TUESDAY);
	if (view.state !== 'ready') throw new Error(view.state);
	return view;
}

/** The box's form as posted: the whole of what is left, or a part, from where it says. */
const pay = (
	db: Db,
	fields: { originalDate?: string; amount?: string; shownLeft?: string; from?: string },
	window = true
) =>
	payEarly(
		db,
		1,
		{
			itemId: CARD,
			originalDate: '2026-10-28',
			paid: 'yes',
			amount: '60',
			shownLeft: '6000',
			...fields
		},
		TUESDAY,
		{ window }
	);

describe('TSK-41fb6d the box asks "Paid from", the account ticked', () => {
	it('offers both, the account checked, each with what it does to the number', async () => {
		const view = await home(await household());
		const html = render(PayBox, {
			props: { items: view.reserved, paying: `${CARD}~2026-10-28`, closeHref: '/', onclose() {} }
		}).body;
		expect(html).toContain('<legend>Paid from</legend>');
		expect(html).toMatch(/name="from" value="account" checked/);
		expect(html).toMatch(/name="from" value="elsewhere"(?! checked)/);
		expect(html).toContain('Somewhere else: cash, another account or a wallet');
		// Held now: from the account the number stays, from somewhere else it goes up.
		expect(html).toContain('Your number stays the same: the money was kept aside for it.');
		expect(html).toContain('Your number goes up by what you paid');
	});

	it('a refused try from somewhere else comes back with somewhere else ticked', async () => {
		const db = await household();
		const refused = await pay(db, { amount: '70', from: 'elsewhere' });
		expect(refused.ok).toBe(false);
		if (refused.ok || refused.status !== 400) throw new Error('not refused in words');
		expect(refused.typed).toEqual({
			itemId: CARD,
			originalDate: '2026-10-28',
			amount: '70',
			from: 'elsewhere'
		});
		const view = await home(db);
		const html = render(PayBox, {
			props: {
				items: view.reserved,
				paying: `${CARD}~2026-10-28`,
				closeHref: '/',
				markProblem: refused.problem,
				markTyped: refused.typed,
				onclose() {}
			}
		}).body;
		expect(html).toMatch(/name="from" value="elsewhere" checked/);
		expect(html).toMatch(/name="from" value="account"(?! checked)/);
	});
});

describe('TSK-e9de2d TSK-f91355 a whole payment from somewhere else', () => {
	it('is kept with the mark, raises the number by 60.00, and says so on Home', async () => {
		const db = await household();
		const before = (await number(db)).amount;
		expect((await pay(db, { from: 'elsewhere' })).ok).toBe(true);

		const plan = await loadPlan(db, 1, TUESDAY);
		const marks = await standingPaidMarks(db, 1, plan.items, plan.settings.timeZone);
		expect(marks).toEqual([expect.objectContaining({ itemId: CARD, elsewhere: true })]);
		expect((await number(db)).amount).toBe(before + 6000);

		const view = await home(db);
		expect(view.reserved.some((r) => r.itemId === CARD)).toBe(false);
		expect(view.paidEarlyLines.map((l) => l.label)).toEqual([
			'Paid early on Tue, Oct 20 2026, from somewhere else'
		]);
	});

	it('from the account (or an old page with no "Paid from") the number stays', async () => {
		for (const from of ['account', undefined]) {
			const db = await household();
			const before = (await number(db)).amount;
			expect((await pay(db, { from })).ok).toBe(true);
			expect((await number(db)).amount).toBe(before);
			expect((await home(db)).paidEarlyLines.map((l) => l.label)).toEqual([
				'Paid early on Tue, Oct 20 2026'
			]);
		}
	});

	it('Undo puts the number back', async () => {
		const db = await household();
		const before = (await number(db)).amount;
		await pay(db, { from: 'elsewhere' });
		const undo = await payEarly(
			db,
			1,
			{ itemId: CARD, originalDate: '2026-10-28', paid: 'no' },
			TUESDAY,
			{ window: true }
		);
		expect(undo.ok).toBe(true);
		expect((await number(db)).amount).toBe(before);
	});

	it('marked again from the account, the mark takes the new choice', async () => {
		const db = await household();
		const before = (await number(db)).amount;
		await pay(db, { from: 'elsewhere' });
		await payEarly(db, 1, { itemId: CARD, originalDate: '2026-10-28', paid: 'no' }, TUESDAY, {
			window: true
		});
		await pay(db, { from: 'account' });
		expect((await number(db)).amount).toBe(before);
	});

	it('the Plan says it beside the payment on "This paycheck"', async () => {
		const db = await household();
		await pay(db, { from: 'elsewhere' });
		const page = await buildPlan(db, 1, TUESDAY);
		if (page.state !== 'ready') throw new Error(page.state);
		const card = page.current!.covers.find((c) => c.itemId === CARD)!;
		expect(card.paidEarly).toBe(true);
		expect(card.elsewhere).toBe(true);
		const html = render(PaycheckCard, {
			props: { paycheck: page.current!, current: true, marking: true }
		}).body;
		expect(html).toContain('Paid early on Tue, Oct 20 2026, from somewhere else');
	});

	it('after the next payday: the number stays, and its paycheck stops keeping money for it', async () => {
		const db = await household();
		const before = (await number(db)).amount;
		const plan = async () => {
			const page = await buildPlan(db, 1, TUESDAY);
			if (page.state !== 'ready') throw new Error(page.state);
			return page.paychecks.flatMap((p) => p.covers).find((c) => c.itemId === CARD)!;
		};
		expect((await plan()).paidEarly).toBe(false);
		const r = await pay(
			db,
			{ originalDate: '2026-11-28', shownLeft: '6000', from: 'elsewhere' },
			false
		);
		expect(r.ok).toBe(true);
		expect((await number(db)).amount).toBe(before);
		const card = await plan();
		expect(card.paidEarly).toBe(true);
		expect(card.elsewhere).toBe(true);
	});
});

describe('TSK-e9de2d TSK-f91355 a part from somewhere else', () => {
	it('is kept with the part, raises the number by the part, and says so on Home', async () => {
		const db = await household();
		const before = (await number(db)).amount;
		expect((await pay(db, { amount: '25', from: 'elsewhere' })).ok).toBe(true);
		const plan = await loadPlan(db, 1, TUESDAY);
		const parts = await listPaidParts(db, 1, plan.items, plan.settings.timeZone);
		expect(parts).toEqual([expect.objectContaining({ amount: 2500, elsewhere: true })]);
		expect((await number(db)).amount).toBe(before + 2500);
		expect((await home(db)).parts.map((p) => p.text)).toEqual([
			'Paid $25.00 early from somewhere else'
		]);
	});

	it('from the account it changes nothing on the number', async () => {
		const db = await household();
		const before = (await number(db)).amount;
		expect((await pay(db, { amount: '25', from: 'account' })).ok).toBe(true);
		expect((await number(db)).amount).toBe(before);
		expect((await home(db)).parts.map((p) => p.text)).toEqual(['Paid $25.00 early']);
	});
});
