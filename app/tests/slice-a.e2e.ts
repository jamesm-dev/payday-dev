import { expect, test, type Page } from './support/test.ts';
import { ITEM_ID, todayNow } from './support/household.ts';

/*
 * Read-only checks of the home, plan and schedule screens: page headers, tappable rows, section
 * Add buttons, the field-and-button alignment, and the phone-only Settings gear. Nothing here
 * submits a form; the saved-message check that changes data is in marks.e2e.ts.
 */

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;

async function box(locator: ReturnType<Page['locator']>) {
	const b = await locator.boundingBox();
	expect(b).not.toBeNull();
	return b!;
}

test.describe('page headers', () => {
	test('the plan and the bills list have a title and a description, and no back link', async ({
		page
	}) => {
		await page.goto('/plan');
		await expect(
			page.getByRole('heading', { name: 'Your next six paychecks', level: 1 })
		).toBeVisible();
		await expect(page.locator('.page-header .description')).toContainText('Each paycheck pays');
		await page.goto('/schedule');
		await expect(page.getByRole('heading', { name: 'Pay and bills', level: 1 })).toBeVisible();
		await expect(page.locator('.page-header .description')).toContainText(
			'Everything Payday knows'
		);
		await expect(page.locator('.page-header .back-link')).toHaveCount(0);
	});

	test('an item and the add form lead back to Pay and bills', async ({ page }) => {
		await page.goto(`/schedule/${ITEM_ID.rent}`);
		await expect(page.getByRole('heading', { name: 'Rent', level: 1 })).toBeVisible();
		const back = page.getByRole('link', { name: 'Back to Pay and bills' });
		await expect(back).toHaveAttribute('href', /\/schedule$/);
		await expect(page.locator('.page-header .description')).toContainText('Every month');
		await expect(page.getByText(/^Back to pay and bills$/)).toHaveCount(0);

		await page.goto('/schedule/new/bill');
		await expect(page.getByRole('heading', { name: 'Add a bill', level: 1 })).toBeVisible();
		await expect(page.getByRole('link', { name: 'Back to Pay and bills' })).toHaveAttribute(
			'href',
			/\/schedule$/
		);
	});
});

test.describe('the back arrow', () => {
	test('sits above the title as a chevron and a name, the page above when nothing came before', async ({
		page
	}) => {
		await page.goto(`/schedule/${ITEM_ID.rent}`);
		const back = page.getByRole('link', { name: 'Back to Pay and bills' });
		await expect(back).toHaveAttribute('href', /\/schedule$/);
		await expect(back).toHaveText('Pay and bills');
		const link = await box(back);
		const title = await box(page.getByRole('heading', { level: 1 }));
		expect(link.y + link.height).toBeLessThanOrEqual(title.y);
		expect(Math.abs(link.x - title.x)).toBeLessThanOrEqual(1);
		expect(link.height).toBeGreaterThanOrEqual(44);
	});

	test('goes back to the page the person came from, and says which', async ({ page }) => {
		// A bill's page, then "This is a loan": the kinds of loan say they came from the bill.
		await page.goto(`/schedule/${ITEM_ID.rent}`);
		await page.waitForLoadState('networkidle');
		await page.getByRole('button', { name: 'This is a loan' }).click();
		await expect(page.getByTestId('kinds')).toBeVisible();
		const back = page.getByRole('link', { name: 'Back to Rent' });
		await expect(back).toHaveText('Rent');
		await back.click();
		await expect(page).toHaveURL(new RegExp(`/schedule/${ITEM_ID.rent}$`));
		await expect(page.getByRole('heading', { name: 'Rent', level: 1 })).toBeVisible();
	});

	test('Settings has one, back to where it was opened from', async ({ page }) => {
		await page.goto('/');
		await page.waitForLoadState('networkidle');
		await page.locator('a[href="/settings"]:visible').first().click();
		await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
		await page.getByRole('link', { name: 'Back to Home' }).click();
		await expect(page).toHaveURL(/\/$/);
		await expect(page.getByTestId('safe-to-spend')).toBeVisible();
	});
});

test.describe('the bills list', () => {
	test('each row is one link, at least 56px tall, with a chevron', async ({ page }) => {
		await page.goto('/schedule');
		const items = page.getByTestId('list-bill').getByRole('listitem');
		expect(await items.count()).toBeGreaterThan(0);
		for (const item of await items.all()) {
			await expect(item.getByRole('link')).toHaveCount(1);
			const link = item.locator('a.row');
			expect((await box(link)).height).toBeGreaterThanOrEqual(56);
			const chevron = await link.evaluate((a) => getComputedStyle(a, '::after').content);
			expect(chevron).not.toBe('none');
		}
		// Opening a row goes to the item.
		const rent = page.getByRole('link', { name: 'Rent', exact: true });
		await expect(rent).toHaveAttribute('href', new RegExp(`/schedule/${ITEM_ID.rent}$`));
	});

	test('each section has an Add button, level with its heading', async ({ page }) => {
		await page.goto('/schedule');
		for (const [heading, add] of [
			['Pay', 'Add pay'],
			['Bills', 'Add a bill'],
			['Loan payments', 'Add a loan payment']
		] as const) {
			const link = page.getByRole('link', { name: add, exact: true });
			await expect(link).toBeVisible();
			await expect(link).toHaveClass(/secondary/);
			expect((await box(link)).height).toBeGreaterThanOrEqual(44);
			const title = await box(page.getByRole('heading', { name: heading, exact: true }));
			const button = await box(link);
			const centre = (b: { y: number; height: number }) => b.y + b.height / 2;
			expect(Math.abs(centre(title) - centre(button))).toBeLessThanOrEqual(2);
		}
	});
});

test.describe('a field and its button', () => {
	test('the balance panel on Home: aligned on a laptop, stacked on a phone', async ({ page }) => {
		await page.goto('/');
		await page
			.locator('details#update-balance')
			.evaluate((d: HTMLDetailsElement) => (d.open = true));
		// Opened, the full date picker takes the plain date box's place: measure once it has.
		await expect(page.locator('#update-balance .datefield.formatted')).toBeVisible();
		const input = await box(page.locator('#balance-amount'));
		const date = await box(page.locator('#balance-asOf'));
		const save = await box(page.getByRole('button', { name: 'Save balance' }));
		if (isPhone(page)) {
			expect(save.y).toBeGreaterThanOrEqual(date.y + date.height - 1);
			expect(date.y).toBeGreaterThanOrEqual(input.y + input.height - 1);
		} else {
			expect(Math.abs(save.y + save.height - (input.y + input.height))).toBeLessThanOrEqual(1);
			expect(Math.abs(save.y + save.height - (date.y + date.height))).toBeLessThanOrEqual(1);
		}
	});

	test('"Change one payment" and "Stop this" on an item', async ({ page }) => {
		await page.goto(`/schedule/${ITEM_ID.rent}`);
		const first = page.getByTestId('payments').getByRole('listitem').first();
		await first.locator('summary').click();
		const date = await box(first.locator('input[name="date"]'));
		const amount = await box(first.locator('input[name="amount"]'));
		const save = await box(first.getByRole('button', { name: 'Save this change' }));
		const end = page.getByRole('button', { name: 'End it' });
		await end.scrollIntoViewIfNeeded();
		const endDate = await box(page.locator('#end-endsOn'));
		const endButton = await box(end);
		await expect(end).toHaveClass(/danger/);
		if (isPhone(page)) {
			expect(save.y).toBeGreaterThanOrEqual(amount.y + amount.height - 1);
			expect(amount.y).toBeGreaterThanOrEqual(date.y + date.height - 1);
			expect(endButton.y).toBeGreaterThanOrEqual(endDate.y + endDate.height - 1);
		} else {
			expect(Math.abs(save.y + save.height - (date.y + date.height))).toBeLessThanOrEqual(1);
			expect(Math.abs(save.y + save.height - (amount.y + amount.height))).toBeLessThanOrEqual(1);
			expect(
				Math.abs(endButton.y + endButton.height - (endDate.y + endDate.height))
			).toBeLessThanOrEqual(1);
		}
	});

	test('TSK-e6eba6 a paycheck bill: its check on the left, its button beside it or under it', async ({
		page
	}) => {
		await page.goto('/plan');
		const row = page.getByTestId('covers').first().getByRole('listitem').first();
		const check = await box(row.locator('.check'));
		const money = await box(row.locator('.money'));
		const name = await box(row.locator('.main'));
		const button = await box(row.getByRole('button').first());
		// Nothing of the old inline form: the box asks how much.
		await expect(row.getByRole('textbox')).toHaveCount(0);
		expect(check.x + check.width).toBeLessThanOrEqual(name.x + 1);
		if (isPhone(page)) {
			expect(button.y).toBeGreaterThanOrEqual(money.y + money.height - 1);
			expect(button.y).toBeGreaterThanOrEqual(name.y + name.height - 1);
			expect(button.x).toBeGreaterThanOrEqual(name.x - 1);
		} else {
			const centre = (b: { y: number; height: number }) => b.y + b.height / 2;
			expect(Math.abs(centre(button) - centre(money))).toBeLessThanOrEqual(2);
			expect(button.x).toBeGreaterThanOrEqual(money.x + money.width);
		}
	});
});

/*
 * "This paycheck": on a day that is not the owner's payday, the Plan opens with the pay already
 * received and what it still pays before the next payday; on payday the first paycheck is today's
 * and there is no extra card. Which of the two today is comes from the page's own first paycheck.
 */
async function expectThisPaycheck(page: Page) {
	await page.goto('/plan');
	const firstPayday = await page.getByTestId('paycheck').first().getAttribute('data-payday');
	const current = page.getByTestId('this-paycheck');
	if (firstPayday === todayNow()) {
		await expect(current).toHaveCount(0);
		return;
	}
	await expect(current.getByRole('heading', { name: 'This paycheck', level: 2 })).toBeVisible();
	const since = (await current.getAttribute('data-payday')) ?? '';
	expect(since < todayNow()).toBe(true);
	await expect(current).toContainText('Still to pay from it, up to and including');
	// No set-asides, no left over and no downloads: what is left of this pay is the number on Home.
	await expect(current.getByTestId('left')).toHaveCount(0);
	await expect(current.getByTestId('set-asides')).toHaveCount(0);
	await expect(current.getByTestId('downloads')).toHaveCount(0);
	// Above the six paychecks.
	const card = await box(current);
	const first = await box(page.getByTestId('paycheck').first());
	expect(card.y + card.height).toBeLessThanOrEqual(first.y);
}

test.describe('TSK-d525c4 TSK-e1b30a the Plan opens with "This paycheck" on a day that is not payday', () => {
	test('with JavaScript', async ({ page }) => {
		await expectThisPaycheck(page);
	});

	test.describe('without JavaScript', () => {
		test.use({ javaScriptEnabled: false });
		test('the same card, drawn by the server', async ({ page }) => {
			await expectThisPaycheck(page);
		});
	});
});

test.describe('TSK-e6eba6 the home screen\'s "Paid early"', () => {
	test('sits beside its bill from 48rem and under it on a phone, the check on the left', async ({
		page
	}) => {
		await page.goto('/');
		const row = page
			.getByTestId('reserved')
			.getByRole('listitem')
			.filter({ has: page.getByRole('button', { name: /^Paid early: / }) })
			.first();
		test.skip((await row.count()) === 0, 'no bill falls before the next payday on this date');
		const check = await box(row.locator('.check'));
		const name = await box(row.locator('.main'));
		const money = await box(row.locator('.money'));
		const button = await box(row.getByRole('button', { name: /^Paid early: / }));
		// Nothing of the old form is on the row: the box asks how much.
		await expect(row.getByRole('textbox')).toHaveCount(0);
		expect(check.x + check.width).toBeLessThanOrEqual(name.x + 1);
		if (isPhone(page)) {
			expect(button.y).toBeGreaterThanOrEqual(money.y + money.height - 1);
			expect(button.y).toBeGreaterThanOrEqual(name.y + name.height - 1);
			expect(button.x).toBeGreaterThanOrEqual(name.x - 1);
		} else {
			const centre = (b: { y: number; height: number }) => b.y + b.height / 2;
			expect(Math.abs(centre(button) - centre(money))).toBeLessThanOrEqual(2);
			expect(button.x).toBeGreaterThanOrEqual(money.x + money.width);
		}
	});
});

test.describe('Settings on Home', () => {
	test('a gear at the top right on a phone, hidden on a laptop', async ({ page }) => {
		await page.goto('/');
		const gear = page.getByRole('main').getByRole('link', { name: 'Settings', exact: true });
		const topbar = page.locator('.topbar').getByRole('link', { name: 'Settings' });
		if (isPhone(page)) {
			await expect(topbar).toBeVisible();
			await expect(topbar).toHaveAttribute('href', /\/settings$/);
			const b = await box(topbar);
			expect(b.width).toBeGreaterThanOrEqual(44);
			expect(b.height).toBeGreaterThanOrEqual(44);
			const width = page.viewportSize()!.width;
			expect(b.x + b.width).toBeGreaterThan(width - 40);
		} else {
			await expect(topbar).toBeHidden();
			await expect(gear).toHaveCount(1);
		}
	});
});
