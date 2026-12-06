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
import PayBox from '#lib/ui/PayEarlyBox.svelte';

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
		// Undo says only that; its full name says what it takes off.
		expect(home).toMatch(/aria-label="Undo paid early: [^"]+"[^>]*>Undo<\/button/);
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

	const CARD = '4~2026-10-28';

	it('each Paid early opens its box, by a link to the page with it open when there is no script', async () => {
		const view = await ready();
		const html = render(HomeNumber, { props: { view, marking: true } }).body;
		expect(html).toContain(`name="pay" value="${CARD}"`);
		expect(html).toContain('aria-controls="pay-early"');
		// Closed: the box has no form in it.
		expect(html).not.toContain('name="shownLeft"');
	});

	it('the box offers Full, Half and another amount, Full ticked, and carries the figure the page showed', async () => {
		const view = await ready();
		const html = render(PayBox, {
			props: { items: view.reserved, paying: CARD, closeHref: '/', onclose: () => {} }
		}).body;
		expect(html).toMatch(/<dialog[^>]*id="pay-early"[^>]*open/);
		expect(html).toContain('Paid early: Credit card minimum');
		expect(html).toMatch(/name="amount" value="60\.00" checked/);
		expect(html).toMatch(/name="amount" value="30\.00"(?! checked)/);
		expect(html).toMatch(/name="amount" value="other"(?! checked)/);
		expect(html).toContain('$30.00');
		expect(html).toMatch(/name="otherAmount"[^>]*value=""/);
		expect(html).toContain('name="shownLeft" value="6000"');
	});

	it('an address for a payment no longer offered opens nothing', async () => {
		const view = await ready();
		const html = render(PayBox, {
			props: { items: view.reserved, paying: '4~2026-11-28', closeHref: '/', onclose: () => {} }
		}).body;
		expect(html).not.toContain('name="shownLeft"');
		expect(html).not.toMatch(/<dialog[^>]*id="pay-early"[^>]*open/);
	});

	it('shows a refusal in its own box and keeps what was typed, without repeating it at the top', async () => {
		const view = await ready();
		const typed = { itemId: '4', originalDate: '2026-10-28', amount: '70' };
		const problem = 'That is more than is left ($60.00).';
		const page = render(HomeNumber, {
			props: { view, marking: true, markProblem: problem, markTyped: typed }
		}).body;
		expect(page).not.toContain('That is more than is left');
		const html = render(PayBox, {
			props: {
				items: view.reserved,
				markProblem: problem,
				markTyped: typed,
				paying: CARD,
				closeHref: '/',
				onclose: () => {}
			}
		}).body;
		expect(html).toMatch(/name="amount" value="other" checked/);
		expect(html).toMatch(/name="otherAmount"[^>]*value="70"/);
		expect(html.match(/That is more than is left/g)).toHaveLength(1);
		expect(html).toMatch(/<form[^>]*class="pay-early[^"]*"[\s\S]*That is more than is left/);
	});

	it('a refused half keeps Half ticked', async () => {
		const view = await ready();
		const html = render(PayBox, {
			props: {
				items: view.reserved,
				closeHref: '/',
				markProblem: 'This was already updated. Check the amount and try again.',
				markTyped: { itemId: '4', originalDate: '2026-10-28', amount: '30.00' },
				paying: CARD,
				onclose: () => {}
			}
		}).body;
		expect(html).toMatch(/name="amount" value="30\.00" checked/);
		expect(html).toMatch(/name="otherAmount"[^>]*value=""/);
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

describe('TSK-e6eba6 what is spoken for shows a check: green when paid, grey when part paid', () => {
	it('a ring before a payment, a grey check once part is paid, a green one once it is all paid', async () => {
		const db = await freshDb();
		await db.insert(owner).values({ id: 1 });
		await seedHousehold(db, { production: false, now: T0, loans: false });
		await setBalance(db, 1, minor(150000), d('2026-10-02'), new Date('2026-10-02T09:00:00Z'));
		const card = (html: string) =>
			html.match(/<li class="checked[^"]*"[^>]*>(?:(?!<\/li>)[\s\S])*Credit card minimum/g) ?? [];
		const draw = async () => {
			const view = await buildHome(db, 1, T0);
			if (view.state !== 'ready') throw new Error(view.state);
			return render(HomeNumber, { props: { view, marking: true } }).body;
		};
		const form = (amount: string, shownLeft: number) => ({
			itemId: '4',
			originalDate: '2026-10-28',
			paid: 'yes',
			amount,
			shownLeft: String(shownLeft)
		});

		expect(card(await draw()).map((row) => row.match(/class="check (\w+)[ "]/)?.[1])).toEqual([
			'due'
		]);

		await markPaidEarlyFromHome(db, 1, form('25.00', 6000), T0);
		// The payment, with $35.00 left, and the part paid on it: both grey.
		expect(card(await draw()).map((row) => row.match(/class="check (\w+)[ "]/)?.[1])).toEqual([
			'part',
			'part'
		]);

		await markPaidEarlyFromHome(db, 1, form('35.00', 3500), T0);
		expect(card(await draw()).map((row) => row.match(/class="check (\w+)[ "]/)?.[1])).toEqual([
			'paid'
		]);
	});
});
