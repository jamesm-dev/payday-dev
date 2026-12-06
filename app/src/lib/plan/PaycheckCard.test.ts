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
import PaycheckCard from './PaycheckCard.svelte';

const T0 = new Date('2026-10-16T12:00:00Z');

async function rentCard(part = false) {
	const db = await freshDb();
	await db.insert(owner).values({ id: 1 });
	await seedHousehold(db, { production: false, now: T0, loans: false });
	await setBalance(db, 1, minor(150000), d('2026-10-02'), new Date('2026-10-02T09:00:00Z'));
	if (part) {
		await payEarly(
			db,
			1,
			{ itemId: '2', originalDate: '2026-11-01', paid: 'yes', amount: '500', shownLeft: '120000' },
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

describe('TSK-e6eba6 the plan card asks how much', () => {
	it('fills the amount with what is left, carries it as shownLeft, and offers Take off for a part', async () => {
		const paycheck = await rentCard(true);
		const html = render(PaycheckCard, { props: { paycheck, marking: true } }).body;
		expect(html).toMatch(/name="amount"[^>]*value="700\.00"/);
		expect(html).toContain('name="shownLeft" value="70000"');
		expect(html).toContain('$700.00 left of $1,200.00');
		expect(html).toContain('action="?/takeOff"');
	});

	it('shows a refusal beside its own payment, keeping what was typed', async () => {
		const paycheck = await rentCard();
		const html = render(PaycheckCard, {
			props: {
				paycheck,
				marking: true,
				refused: {
					itemId: '2',
					originalDate: '2026-11-01',
					amount: '5000',
					problem: 'That is more than is left ($1,200.00).'
				}
			}
		}).body;
		expect(html).toMatch(/name="amount"[^>]*value="5000"/);
		expect(html).toContain('That is more than is left');
	});
});
