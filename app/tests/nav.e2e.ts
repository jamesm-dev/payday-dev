import { expect, test, type Page } from './support/test.ts';
import { SIGNED_OUT } from './support/auth.ts';
import { mainNav, moreTab } from './support/nav.ts';

/*
 * Read-only checks of the main navigation, on every project: a left sidebar from 48rem (768px) up and a
 * tab bar along the bottom below it. The sidebar has every section; the tab bar has Home, Bills,
 * Goals and Loans, and More, which opens a drawer with Plan and Update (the owner's order,
 * 2026-12-07). The journey has finished setup by now, so the owner is signed in with a finished
 * household. Nothing here changes anything.
 */

const WIDE_FROM = 768;
const PAGES = ['/', '/plan', '/checkin', '/schedule', '/loans', '/settings'];

const isWide = (page: Page) => (page.viewportSize()?.width ?? 0) >= WIDE_FROM;

async function expectNoSidewaysScroll(page: Page) {
	const { scroll, client } = await page.evaluate(() => ({
		scroll: document.documentElement.scrollWidth,
		client: document.documentElement.clientWidth
	}));
	expect(scroll).toBeLessThanOrEqual(client);
}

test.describe('the main navigation: what it holds', () => {
	for (const path of PAGES) {
		test(`${path} has one Main landmark with the six sections`, async ({ page }) => {
			await page.goto(path);
			await expect(mainNav(page)).toHaveCount(1);
			const wide = isWide(page);
			for (const name of ['Home', 'Bills', 'Loans', 'Goals']) {
				await expect(mainNav(page).getByRole('link', { name, exact: true })).toBeVisible();
			}
			// Plan and Update: in the sidebar on a laptop; on a phone, under More.
			await expect(moreTab(page)).toBeVisible({ visible: !wide });
			if (!wide) {
				await expect(mainNav(page).getByRole('link', { name: 'Plan', exact: true })).toBeHidden();
				await moreTab(page).click();
			}
			for (const name of ['Plan', 'Update']) {
				await expect(mainNav(page).getByRole('link', { name, exact: true })).toBeVisible();
			}
			// The brand and Settings are the sidebar's; the tab bar leaves them out.
			await expect(mainNav(page).getByRole('link', { name: 'Payday', exact: true })).toBeVisible({
				visible: wide
			});
			await expect(mainNav(page).getByRole('link', { name: 'Settings', exact: true })).toBeVisible({
				visible: wide
			});
		});
	}

	test('lists the sections in order, and leaves the icons out of the names', async ({ page }) => {
		await page.goto('/plan');
		// A drawer row's first line is its name; its second says what the page is for.
		const shown = async () =>
			(await mainNav(page).locator('ul a:visible, summary:visible').allInnerTexts()).map(
				(n) => n.trim().split('\n')[0]
			);
		if (isWide(page)) {
			expect(await shown()).toEqual(['Home', 'Plan', 'Update', 'Bills', 'Loans', 'Goals']);
		} else {
			expect(await shown()).toEqual(['Home', 'Bills', 'Goals', 'Loans', 'More']);
			await moreTab(page).click();
			expect(await shown()).toEqual(['Home', 'Bills', 'Goals', 'Loans', 'More', 'Plan', 'Update']);
		}
	});

	test('on a phone, More opens a drawer with Plan and Update; Escape or a tap beside closes it', async ({
		page
	}) => {
		test.skip(isWide(page), 'the sidebar shows every section');
		await page.emulateMedia({ reducedMotion: 'reduce' }); // measured still, not sliding up
		await page.goto('/schedule');
		await page.waitForLoadState('networkidle');
		const drawer = mainNav(page).locator('.drawer');
		await expect(drawer).toBeHidden();
		await moreTab(page).click();
		await expect(drawer).toBeVisible();
		// Just above the tab bar, the full width of the screen.
		const sheet = (await drawer.boundingBox())!;
		const bar = (await mainNav(page).locator('.tabs').boundingBox())!;
		expect(Math.abs(sheet.y + sheet.height - bar.y)).toBeLessThanOrEqual(1);
		expect(Math.round(sheet.width)).toBe(page.viewportSize()!.width);

		await page.keyboard.press('Escape');
		await expect(drawer).toBeHidden();
		await expect(moreTab(page)).toBeFocused();

		await moreTab(page).click();
		await page.mouse.click(sheet.x + sheet.width / 2, sheet.y / 2);
		await expect(drawer).toBeHidden();

		// A section in it opens, closes the drawer, and More shows as the current tab.
		await moreTab(page).click();
		await mainNav(page).getByRole('link', { name: 'Update', exact: true }).click();
		await expect(page).toHaveURL(/\/checkin$/);
		await expect(drawer).toBeHidden();
		await expect(moreTab(page)).toHaveClass(/here/);

		// Each row is the page's name, with what it is for read as its description.
		await moreTab(page).click();
		const plan = mainNav(page).getByRole('link', { name: 'Plan', exact: true });
		await expect(plan).toHaveAccessibleDescription('What each paycheck pays, payday by payday');
	});

	test('on a phone, the five tabs have the same icon over the same name, in one line, and Goals sits on an orange shape rising out of the bar', async ({
		page
	}) => {
		test.skip(isWide(page), 'the sidebar has no tab bar');
		await page.goto('/schedule');
		const nav = (await mainNav(page).boundingBox())!;
		const bar = (await mainNav(page).locator('.tabs').boundingBox())!;
		const tabs = [
			...['Home', 'Bills', 'Goals', 'Loans'].map((name) =>
				mainNav(page).getByRole('link', { name, exact: true })
			),
			moreTab(page)
		];
		const looks = [];
		for (const tab of tabs) {
			const icon = (await tab.locator('.icon').boundingBox())!;
			const label = tab.locator('.label');
			const name = (await label.boundingBox())!;
			// Its icon over its name, both centred on the tab.
			expect(icon.y + icon.height).toBeLessThanOrEqual(name.y + 1);
			expect(Math.abs(icon.x + icon.width / 2 - (name.x + name.width / 2))).toBeLessThanOrEqual(1);
			looks.push({
				iconTop: Math.round(icon.y),
				iconSize: Math.round(icon.width),
				nameTop: Math.round(name.y),
				nameSize: await label.evaluate((el) => getComputedStyle(el).fontSize)
			});
		}
		// The same size, and on the same lines, Goals included.
		for (const look of looks.slice(1)) expect(look).toEqual(looks[0]);

		const goals = tabs[2];
		const arc = (await goals.locator('.arc').boundingBox())!;
		const icon = (await goals.locator('.icon').boundingBox())!;
		const name = (await goals.locator('.label').boundingBox())!;
		// Round at the top, rising out of the bar; square at the bottom, which is the bar's.
		expect(arc.y).toBeLessThan(bar.y);
		expect(Math.abs(arc.y + arc.height - (nav.y + nav.height))).toBeLessThanOrEqual(1);
		expect(Math.abs(arc.x + arc.width / 2 - bar.x - bar.width / 2)).toBeLessThanOrEqual(1);
		const corners = await goals.locator('.arc').evaluate((el) => {
			const style = getComputedStyle(el);
			return [
				style.borderTopLeftRadius,
				style.borderBottomLeftRadius,
				style.borderBottomRightRadius
			];
		});
		expect(corners[0]).not.toBe('0px');
		expect(corners.slice(1)).toEqual(['0px', '0px']);
		// Its icon and its name are on it.
		for (const part of [icon, name]) {
			expect(part.x).toBeGreaterThanOrEqual(arc.x);
			expect(part.x + part.width).toBeLessThanOrEqual(arc.x + arc.width);
			expect(part.y).toBeGreaterThanOrEqual(arc.y);
		}
	});

	test('on a phone, each row in the More drawer has its icon at the left of its name', async ({
		page
	}) => {
		test.skip(isWide(page), 'the sidebar shows every section');
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.goto('/schedule');
		await moreTab(page).click();
		for (const name of ['Plan', 'Update']) {
			const row = mainNav(page).getByRole('link', { name, exact: true });
			const icon = (await row.locator('.tile').boundingBox())!;
			const words = (await row.locator('.name').boundingBox())!;
			expect(icon.x + icon.width, name).toBeLessThanOrEqual(words.x);
			expect(icon.x, name).toBeLessThan(32);
		}
	});
});

test.describe('the main navigation: where it sits', () => {
	test('is a left sidebar on a wide screen and along the bottom on a phone', async ({ page }) => {
		await page.goto('/plan');
		const box = await mainNav(page).boundingBox();
		const viewport = page.viewportSize()!;
		expect(box).not.toBeNull();
		if (isWide(page)) {
			// A sidebar: against the left edge, taller than wide, the full height of the screen.
			expect(box!.x).toBeLessThanOrEqual(1);
			expect(box!.height).toBeGreaterThan(box!.width);
			expect(Math.round(box!.height)).toBe(viewport.height);
			// It stays put as the page scrolls.
			await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
			const after = (await mainNav(page).boundingBox())!;
			expect(after.x).toBeLessThanOrEqual(1);
			expect(after.y).toBeLessThanOrEqual(1);
			// Settings, then Sign out, sit at the bottom of it, below the six sections.
			const settings = (await mainNav(page).getByRole('link', { name: 'Settings' }).boundingBox())!;
			const goals = (await mainNav(page).getByRole('link', { name: 'Goals' }).boundingBox())!;
			const signOut = (await mainNav(page)
				.getByRole('button', { name: 'Sign out', exact: true })
				.boundingBox())!;
			expect(settings.y).toBeGreaterThan(goals.y + goals.height);
			expect(signOut.y).toBeGreaterThanOrEqual(settings.y + settings.height - 1);
			expect(signOut.y + signOut.height).toBeGreaterThan(viewport.height - 32);
		} else {
			expect(Math.round(box!.y + box!.height)).toBe(viewport.height);
			for (const link of await mainNav(page).locator('ul a:visible, summary:visible').all()) {
				expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(48);
			}
		}
	});

	test('never covers the end of a long page', async ({ page }) => {
		await page.goto('/plan');
		await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
		const last = await page.evaluate(() => {
			const main = document.querySelector('main')!;
			const parts = main.querySelectorAll('*');
			return parts[parts.length - 1].getBoundingClientRect().bottom;
		});
		const nav = (await mainNav(page).boundingBox())!;
		if (isWide(page)) {
			// Beside the sidebar, not under it.
			const box = await page.evaluate(
				() => document.querySelector('main')!.getBoundingClientRect().left
			);
			expect(box).toBeGreaterThanOrEqual(nav.x + nav.width);
			expect(last).toBeGreaterThan(0);
		} else {
			expect(last).toBeLessThanOrEqual(nav.y + 1);
		}
	});

	test('does not scroll sideways, even at 320px wide', async ({ page }) => {
		for (const width of [320, page.viewportSize()!.width]) {
			await page.setViewportSize({ width, height: 700 });
			for (const path of PAGES) {
				await page.goto(path);
				await expectNoSidewaysScroll(page);
			}
		}
	});
});

test.describe('the main navigation: the current section', () => {
	/** The current section as shown: on a phone, Plan and Update show as current inside More. */
	async function sectionOf(page: Page) {
		if (!isWide(page) && (await moreTab(page).evaluate((s) => s.classList.contains('here')))) {
			await moreTab(page).click();
		}
		const current = mainNav(page).locator('a[aria-current="page"]:visible');
		return (await current.allInnerTexts()).map((t) => t.trim().split('\n')[0]);
	}

	test('Home is current on / only', async ({ page }) => {
		await page.goto('/');
		expect(await sectionOf(page)).toEqual(['Home']);
		await page.goto('/plan');
		expect(await sectionOf(page)).toEqual(['Plan']);
	});

	test('a section stays current on the pages below it', async ({ page }) => {
		await page.goto('/checkin/history');
		expect(await sectionOf(page)).toEqual(['Update']);

		await page.goto('/schedule');
		await page.locator('main ul a').first().click();
		await expect(page).toHaveURL(/\/schedule\/[^/]+$/);
		expect(await sectionOf(page)).toEqual(['Bills']);

		// Settings is the sidebar's; on a phone it is reached from Home.
		await page.goto('/settings/reminders');
		expect(await sectionOf(page)).toEqual(isWide(page) ? ['Settings'] : []);
	});
});

test.describe('the main navigation: where it does not show', () => {
	test.describe('signed out', () => {
		test.use({ storageState: SIGNED_OUT });

		test('is not on the sign-in page', async ({ page }) => {
			await page.goto('/signin');
			await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
			await expect(page.getByRole('navigation')).toHaveCount(0);
		});

		test('is not on the offline page', async ({ page }) => {
			await page.goto('/offline');
			await expect(page.getByRole('heading', { name: "You're offline" })).toBeVisible();
			await expect(page.getByRole('navigation')).toHaveCount(0);
		});
	});

	test('is not on the offline page for a signed-in owner either', async ({ page }) => {
		await page.goto('/offline');
		await expect(page.getByRole('heading', { name: "You're offline" })).toBeVisible();
		await expect(mainNav(page)).toHaveCount(0);
	});
});

test.describe('the main navigation: with JavaScript off', () => {
	test.use({ javaScriptEnabled: false });

	test('tapping a tab on a page that sends no script still navigates', async ({ page }) => {
		await page.goto('/schedule');
		await expect(page.locator('main h1')).toHaveText('Pay and bills');
		await mainNav(page).getByRole('link', { name: 'Loans', exact: true }).click();
		await expect(page).toHaveURL(/\/loans$/);
		await expect(mainNav(page).locator('[aria-current="page"]:visible')).toHaveText(/Loans/);
	});

	test('on a phone, More opens its drawer without script too', async ({ page }) => {
		test.skip(isWide(page), 'the sidebar shows every section');
		await page.goto('/schedule');
		await moreTab(page).click();
		await mainNav(page).getByRole('link', { name: 'Plan', exact: true }).click();
		await expect(page).toHaveURL(/\/plan$/);
		await expect(mainNav(page).locator('.drawer')).toBeHidden();
	});
});

test.describe('settings', () => {
	test('lists the reminders and security, and the home footer is one Settings link', async ({
		page
	}) => {
		await page.goto('/settings');
		await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
		await expect(page.getByRole('main').getByRole('link', { name: 'Reminders' })).toHaveAttribute(
			'href',
			/\/settings\/reminders$/
		);
		await expect(page.getByRole('main').getByRole('link', { name: 'Security' })).toHaveAttribute(
			'href',
			/\/settings\/security$/
		);

		await page.goto('/');
		const footer = page.getByRole('main').locator('.footer-links');
		await expect(footer.getByRole('link')).toHaveCount(1);
		await expect(footer.getByRole('link', { name: 'Settings' })).toHaveAttribute(
			'href',
			/\/settings$/
		);
		await expect(page.getByRole('navigation', { name: 'More' })).toHaveCount(0);
	});

	test('the top-level pages no longer carry a Back to my number link', async ({ page }) => {
		for (const path of ['/plan', '/schedule', '/loans', '/checkin']) {
			await page.goto(path);
			await expect(page.getByRole('link', { name: 'Back to my number' })).toHaveCount(0);
		}
	});
});

test.describe('signing out', () => {
	/*
	 * Only that the buttons are there and post to the Security page's sign-out action: the projects
	 * share one session, so clicking here would sign the others out. auth.e2e.ts signs out for real.
	 */
	const action = (page: Page) => new URL('/settings/security?/signout', page.url()).href;

	test('the sidebar has Sign out under Settings; the tab bar leaves it out', async ({ page }) => {
		await page.goto('/plan');
		// Found by its text, not its role: on a phone it is in the page but hidden, which a role
		// query cannot see.
		const form = mainNav(page).locator('form', { hasText: 'Sign out' });
		await expect(form).toHaveCount(1);
		await expect(form).toHaveAttribute('method', 'POST');
		expect(await form.evaluate((f: HTMLFormElement) => f.action)).toBe(action(page));
		await expect(mainNav(page).getByRole('button', { name: 'Sign out', exact: true })).toBeVisible({
			visible: isWide(page)
		});
	});

	test('the Settings page has Sign out on every size', async ({ page }) => {
		await page.goto('/settings');
		const main = page.getByRole('main');
		await expect(main.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
		const form = main.locator('form', { hasText: 'Sign out' });
		await expect(form).toHaveAttribute('method', 'POST');
		expect(await form.evaluate((f: HTMLFormElement) => f.action)).toBe(action(page));
	});
});

test.describe('one page width', () => {
	test('every page puts its content in the same column', async ({ page }) => {
		const paths = [...PAGES, '/checkin/history', '/settings/reminders', '/settings/security'];
		const boxes: Record<string, { left: number; width: number }> = {};
		for (const path of paths) {
			await page.goto(path);
			const box = (await page.getByRole('main').boundingBox())!;
			boxes[path] = { left: Math.round(box.x), width: Math.round(box.width) };
		}
		const first = boxes[paths[0]];
		for (const path of paths) expect(boxes[path], path).toEqual(first);
	});
});

test.describe('dividers', () => {
	test('a row has a line under it only when something follows it, and never one above', async ({
		page
	}) => {
		for (const path of [...PAGES, '/checkin/history', '/settings/security']) {
			await page.goto(path);
			const wrong = await page.evaluate(() =>
				[...document.querySelectorAll('ul.lines')].flatMap((ul) => {
					const rows = [...ul.children];
					return rows.flatMap((row, i) => {
						const style = getComputedStyle(row);
						const under = parseFloat(style.borderBottomWidth) > 0;
						const above = parseFloat(style.borderTopWidth) > 0;
						// In a paycheck card no list has a line under its last row: the card's foot draws its own.
						const followed =
							i < rows.length - 1 || (ul.nextElementSibling !== null && !ul.closest('.paycheck'));
						const text = (row.textContent ?? '').trim().slice(0, 30);
						return under !== followed || above ? [`${text} (under ${under}, above ${above})`] : [];
					});
				})
			);
			expect(wrong, path).toEqual([]);
		}
	});
});
