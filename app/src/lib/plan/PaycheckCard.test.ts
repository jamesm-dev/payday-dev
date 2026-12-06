/* TSK-e6eba6 the plan's "Paid early" form asks how much, and a refusal sits beside its payment. */
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import { parseCalDate as d } from '#lib/domain/dates.ts';
import { minor } from '#lib/domain/money.ts';
import { owner } from '#lib/server/db/schema.ts';
import { freshDb } from '#lib/server/db/testing.ts';
import { payEarly } from '#lib/server/money/homeMark.ts';
import { buildPlan } from '#lib/server/money/planView.ts';
import { seedHousehold } from '#lib/server/money/seed.ts';
import { setBalance } from '#lib/server/money/store.ts';
import PayEarlyBox, { type Payable } from '#lib/ui/PayEarlyBox.svelte';
import PaycheckCard from './PaycheckCard.svelte';

const T0 = new Date('2026-10-16T12:00:00Z');

async function rentCard(part: boolean | 'whole' = false) {
	const db = await freshDb();
	await db.insert(owner).values({ id: 1 });
	await seedHousehold(db, { production: false, now: T0, loans: false });
	await setBalance(db, 1, minor(150000), d('2026-10-02'), new Date('2026-10-02T09:00:00Z'));
	if (part) {
		await payEarly(
			db,
			1,
			{
				itemId: '2',
				originalDate: '2026-11-01',
				paid: 'yes',
				amount: part === 'whole' ? '1200' : '500',
				shownLeft: '120000'
			},
			T0,
			{ window: false }
		);
	}
	const page = await buildPlan(db, 1, T0);
	if (page.state !== 'ready') throw new Error('empty');
	const paycheck = page.paychecks.find((p) =>
		p.covers.some((c) => c.itemId === '2' && c.originalDate === '2026-11-01')
	)!;
	return paycheck;
}

describe('TSK-e6eba6 the plan card: Paid early opens the same box as Home, and each bill has its check', () => {
	it('Paid early is a button that opens the box, by the page with it open when there is no script', async () => {
		const paycheck = await rentCard(true);
		const html = render(PaycheckCard, { props: { paycheck, marking: true } }).body;
		expect(html).toContain('name="pay" value="2~2026-11-01"');
		expect(html).toContain('aria-controls="pay-early"');
		// Nothing of the old inline form: the box asks how much.
		expect(html).not.toContain('name="shownLeft"');
		expect(html).not.toContain('How much');
		expect(html).toContain('$700.00 left of $1,200.00');
		expect(html).toContain('action="?/takeOff"');
	});

	it('the box offers what is left, its half, or another amount, and sends the paycheck back', async () => {
		const paycheck = await rentCard(true);
		const rent = paycheck.covers.find((c) => c.itemId === '2' && c.originalDate === '2026-11-01')!;
		expect(rent).toMatchObject({
			left: '$700.00',
			leftField: '700.00',
			leftMinor: 70000,
			half: { amount: '$350.00', field: '350.00' }
		});
		const items: Payable[] = [
			{ ...rent, amount: rent.left, payday: paycheck.iso, held: rent.heldNow }
		];
		const html = render(PayEarlyBox, {
			props: { items, paying: '2~2026-11-01', closeHref: '/plan', onclose: () => {} }
		}).body;
		expect(html).toMatch(/name="amount" value="700\.00" checked/);
		expect(html).toMatch(/name="amount" value="350\.00"(?! checked)/);
		expect(html).toContain('name="shownLeft" value="70000"');
		expect(html).toContain(`name="payday" value="${paycheck.iso}"`);
		expect(html).toContain(`href="/plan#paycheck-${paycheck.iso}"`);
	});

	it('a bill paid in full has the green check, a part paid the grey one, one still to pay a ring', async () => {
		const states = (paycheck: Awaited<ReturnType<typeof rentCard>>) => {
			const html = render(PaycheckCard, { props: { paycheck, marking: true } }).body;
			return [...html.matchAll(/class="check (\w+)[ "]/g)].map((m) => m[1]);
		};
		const before = await rentCard();
		const after = await rentCard(true);
		const rentAt = (p: typeof before) =>
			p.covers.findIndex((c) => c.itemId === '2' && c.originalDate === '2026-11-01');
		expect(states(before)).toHaveLength(before.covers.length);
		expect(states(before)[rentAt(before)]).toBe('due');
		expect(states(after)[rentAt(after)]).toBe('part');
		const whole = await rentCard('whole');
		expect(states(whole)[rentAt(whole)]).toBe('paid');
		// The plan card without marks (after a payday update) shows the checks too.
		const plain = render(PaycheckCard, { props: { paycheck: before } }).body;
		expect(plain).toContain('class="check due');
	});
});
