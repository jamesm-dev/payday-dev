/* TSK-342C1F "Paid early" forms belong to the home screen only: setup's all-set screen has no `paid` action. */
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import { parseCalDate as d } from '#lib/domain/dates.ts';
import { minor } from '#lib/domain/money.ts';
import { freshDb } from '#lib/server/db/testing.ts';
import { owner } from '#lib/server/db/schema.ts';
import { buildHome } from '#lib/server/money/home.ts';
import { markPaidEarlyFromHome } from '#lib/server/money/homeMark.ts';
import { seedHousehold } from '#lib/server/money/seed.ts';
import { setBalance } from '#lib/server/money/store.ts';
import HomeNumber from './HomeNumber.svelte';

const T0 = new Date('2026-10-16T12:00:00Z');

describe('TSK-342C1F HomeNumber draws Paid early only when asked to', () => {
	it('has no paid form or help line without `marking` (setup), and has them with it (home)', async () => {
		const db = await freshDb();
		await db.insert(owner).values({ id: 1 });
		await seedHousehold(db, { production: false, now: T0, loans: false });
		await setBalance(db, 1, minor(150000), d('2026-10-02'), new Date('2026-10-02T09:00:00Z'));
		const first = await buildHome(db, 1, T0);
		if (first.state !== 'ready') throw new Error(first.state);
		await markPaidEarlyFromHome(
			db,
			1,
			{ itemId: '4', originalDate: '2026-10-28', paid: 'yes' },
			T0
		);
		const view = await buildHome(db, 1, T0);
		if (view.state !== 'ready') throw new Error(view.state);

		const plain = render(HomeNumber, { props: { view } }).body;
		expect(plain).not.toContain('?/paid');
		expect(plain).not.toContain('Paid early</button');
		expect(plain).not.toContain('Tap Paid early');
		expect(plain).toContain('Paid early on');

		const home = render(HomeNumber, { props: { view, marking: true } }).body;
		expect(home).toContain('action="?/paid"');
		expect(home).toContain('Tap Paid early');
		expect(home).toContain('Undo paid early');
	});
});

describe('TSK-e6eba6 the "Paid early" form asks how much', () => {
	async function ready() {
		const db = await freshDb();
		await db.insert(owner).values({ id: 1 });
		await seedHousehold(db, { production: false, now: T0, loans: false });
		await setBalance(db, 1, minor(150000), d('2026-10-02'), new Date('2026-10-02T09:00:00Z'));
		const view = await buildHome(db, 1, T0);
		if (view.state !== 'ready') throw new Error(view.state);
		return view;
	}

	it('fills the amount with what is left and carries the figure the page showed', async () => {
		const view = await ready();
		const html = render(HomeNumber, { props: { view, marking: true } }).body;
		expect(html).toMatch(/name="amount"[^>]*value="60\.00"/);
		expect(html).toContain('name="shownLeft" value="6000"');
	});

	it('shows a refusal beside its own row and keeps what was typed, without repeating it at the top', async () => {
		const view = await ready();
		const typed = { itemId: '4', originalDate: '2026-10-28', amount: '70' };
		const html = render(HomeNumber, {
			props: {
				view,
				marking: true,
				markProblem: 'That is more than is left ($60.00).',
				markTyped: typed
			}
		}).body;
		expect(html).toMatch(/name="amount"[^>]*value="70"/);
		expect(html.match(/That is more than is left/g)).toHaveLength(1);
		expect(html).toMatch(/<form[^>]*class="mark pay[^"]*"[\s\S]*That is more than is left/);
	});

	it('shows the refusal at the top when no row on the page matches what was typed', async () => {
		const view = await ready();
		const html = render(HomeNumber, {
			props: {
				view,
				marking: true,
				markProblem: 'This was already updated. Check the amount and try again.',
				markTyped: { itemId: '99', originalDate: '2026-10-28', amount: '10' }
			}
		}).body;
		expect(html.match(/This was already updated/g)).toHaveLength(1);
		expect(html).not.toMatch(/value="10"/);
	});
});
