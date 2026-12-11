import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import {
	expect,
	test,
	type Browser,
	type BrowserContextOptions,
	type Locator,
	type Page,
	type TestInfo
} from './support/test.ts';
import { addDays, type CalDate } from '../src/lib/domain/dates.ts';
import { dateText, moneyText } from '../src/lib/format.ts';
import { SIGNED_OUT } from './support/auth.ts';
import { openExpenseBox } from './support/boxes.ts';
import { JOURNEY_TIME_ZONE, todayNow } from './support/household.ts';
import { newAddress, newEmail, signUp } from './support/people.ts';

/*
 * Phase 15, savings goals (ADR-0032) and tags (ADR-0031), walked in a browser at iPhone, Android
 * and laptop sizes, each with JavaScript and without. Goals change a household's number, so they never touch the shared
 * owner: a person of their own, made by the first project (goals-iphone), who signs up and sets up a
 * household (pay every two weeks falling today, a balance, one bill); goals-android and goals-laptop
 * run after it and carry on in that same account, because a sign-up costs one of the site's 30 an
 * hour. Every walk has goals of its own (named for the project and the mode) and removes them, which
 * gives back what they took off the number. The tag walks likewise make tags of their own and remove
 * them, and leave the bill, Rent, at General, as guided setup made it.
 */
test.use({ storageState: SIGNED_OUT, locale: 'en-US', timezoneId: JOURNEY_TIME_ZONE });

const money = (n: number) => moneyText(n, 'USD');
const BALANCE = '5,000.00';
const ORDER = ['goals-iphone', 'goals-android', 'goals-laptop'];
const ACCOUNT = 'test-results/goals-account.json';

type SavedSession = Exclude<BrowserContextOptions['storageState'], string | undefined>;

/** The session the first project saved, for any browser: WebKit's cookies made Lax for Chromium. */
function savedSession() {
	const saved = JSON.parse(readFileSync(ACCOUNT, 'utf8')) as SavedSession;
	for (const cookie of saved.cookies) {
		if (cookie.sameSite === 'None' && !cookie.secure) cookie.sameSite = 'Lax';
	}
	return saved;
}

/** Signs up and walks guided setup: pay today every two weeks, a balance, one bill. */
async function newPersonWithBill(page: Page, today: CalDate) {
	await signUp(page, { email: newEmail(), address: newAddress() });
	await page.getByRole('link', { name: "I've saved these" }).click();
	const notNow = page.getByRole('button', { name: 'Not now' });
	const welcome = page.getByRole('heading', { name: "Let's set up Payday" });
	await notNow.or(welcome).first().waitFor();
	if (await notNow.isVisible()) await notNow.click();
	await expect(page).toHaveURL(/\/setup$/);
	await page.waitForLoadState('networkidle');
	await page.getByRole('button', { name: 'Start' }).click();

	await expect(page.getByRole('heading', { name: 'Your currency and time zone' })).toBeVisible();
	await page.waitForLoadState('networkidle');
	await page.getByLabel('Currency').selectOption('USD');
	await page.getByLabel('Time zone').selectOption(JOURNEY_TIME_ZONE);
	await page.getByRole('button', { name: 'Continue' }).click();

	await expect(page.getByRole('heading', { name: 'Your pay' })).toBeVisible();
	await page.waitForLoadState('networkidle');
	await page.getByLabel('Pay each payday').fill('2,000.00');
	await page.getByRole('radio', { name: 'Every two weeks' }).check();
	await page.getByLabel('Your last or next payday').fill(today);
	await page.getByRole('button', { name: 'Continue' }).click();

	await expect(page.getByRole('heading', { name: 'What is in your account today?' })).toBeVisible();
	await page.waitForLoadState('networkidle');
	await page.getByLabel('Balance', { exact: true }).fill(BALANCE);
	await page.getByRole('button', { name: 'Continue' }).click();

	await expect(page.getByRole('heading', { name: 'Your bills' })).toBeVisible();
	await page.waitForLoadState('networkidle');
	await page.getByLabel('What is it called?').fill('Rent');
	await page.getByLabel('How much is each payment?').fill('100.00');
	await page.getByRole('radio', { name: 'Every 2 weeks' }).check();
	await page.getByLabel('Date of the next payment').fill(addDays(today, 7));
	await page.getByRole('button', { name: "That's all" }).click();

	await expect(page.getByRole('heading', { name: 'Loan payments' })).toBeVisible();
	await page.waitForLoadState('networkidle');
	await page.getByRole('button', { name: "That's all" }).click();
	await expect(page.getByRole('heading', { name: "You're all set" })).toBeVisible();
	await page.getByRole('button', { name: 'Open Payday' }).click();
	await expect(page).toHaveURL(/\/$/);
	await expect(page.getByTestId('safe-to-spend')).toBeVisible();
}

/** True once this worker has made the account (goals-iphone only; a restarted worker makes another). */
let made = false;

/** The person: made by the first project's first test, carried on by every later one. */
async function ensureAccount(browser: Browser, info: TestInfo): Promise<CalDate> {
	const at = ORDER.indexOf(info.project.name);
	expect(at, `${info.project.name} is one of the goals projects`).toBeGreaterThanOrEqual(0);
	const today = todayNow();
	if (at > 0) {
		expect(existsSync(ACCOUNT), 'goals-iphone left the account to carry on in').toBe(true);
		return today;
	}
	if (made) return today;
	const context = await browser.newContext({ ...info.project.use, storageState: SIGNED_OUT });
	const page = await context.newPage();
	await newPersonWithBill(page, today);
	mkdirSync(dirname(ACCOUNT), { recursive: true });
	await page.context().storageState({ path: ACCOUNT });
	await context.close();
	made = true;
	return today;
}

/** The home screen's number, in minor units, read from its text ("$4,900.00" or "-$5.00"). */
async function homeNumber(page: Page): Promise<number> {
	await page.goto('/');
	const text = (await page.getByTestId('safe-to-spend').textContent()) ?? '';
	return Number(text.replace(/[^\d-]/g, ''));
}

type Walk = { page: Page; today: CalDate; tag: string };

/** A walk: a browser of its own for the mode, then `body`. */
function walks(id: string, title: string, body: (walk: Walk, info: TestInfo) => Promise<void>) {
	for (const script of [true, false]) {
		test(`${id} ${title}, ${script ? 'with' : 'without'} JavaScript`, async ({ browser }, info) => {
			test.setTimeout(240_000);
			const today = await ensureAccount(browser, info);
			const context = await browser.newContext({
				...info.project.use,
				locale: 'en-US',
				timezoneId: JOURNEY_TIME_ZONE,
				javaScriptEnabled: script,
				storageState: savedSession()
			});
			const page = await context.newPage();
			const tag = `${info.project.name.replace('goals-', '')}${script ? 'Js' : 'Plain'}`;
			try {
				await body({ page, today, tag }, info);
			} finally {
				await context.close();
			}
		});
	}
}

/** Adds a goal on the form and lands on the list. */
async function addGoal(page: Page, name: string, target: string, by?: CalDate) {
	await page.goto('/goals/new');
	await page.locator('#goal-name').fill(name);
	await page.locator('#goal-target').fill(target);
	if (by) await page.locator('#goal-date').fill(by);
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page).toHaveURL(/\/goals$/);
}

const goalCard = (page: Page, name: string) =>
	page.getByTestId('goal').filter({ has: page.getByText(name, { exact: true }) });

async function openGoal(page: Page, name: string) {
	await page.goto('/goals');
	await goalCard(page, name).getByRole('link').click();
	await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

async function removeGoal(page: Page, name: string) {
	await openGoal(page, name);
	await page.locator('details.confirm summary').click();
	await page.getByRole('button', { name: 'Yes, remove it' }).click();
	await expect(page).toHaveURL(/\/goals$/);
	await expect(goalCard(page, name)).toHaveCount(0);
}

async function putIn(page: Page, amount: string) {
	await page.locator('#deposit-amount').fill(amount);
	await page.getByRole('button', { name: 'Put in', exact: true }).click();
}

async function takeOut(page: Page, amount: string) {
	await page.locator('#withdraw-amount').fill(amount);
	await page.getByRole('button', { name: 'Take out', exact: true }).click();
}

walks(
	'TSK-9c6982',
	'Goals sits after Loans; a goal is added, edited, marked reached and removed',
	async ({ page, tag }, info) => {
		const nav = page.getByRole('navigation', { name: 'Main' });
		await page.goto('/goals');
		const names = (await nav.locator('ul a:visible, summary:visible').allInnerTexts()).map((n) =>
			n.trim()
		);
		// The sidebar has every section; a phone's tab bar has four and More (the owner's order).
		const wide = (page.viewportSize()?.width ?? 0) >= 768;
		expect(names).toEqual(
			wide
				? ['Home', 'Plan', 'Update', 'Bills', 'Loans', 'Goals']
				: ['Home', 'Bills', 'Goals', 'Loans', 'More']
		);
		await expect(nav.getByRole('link', { name: 'Goals', exact: true })).toHaveAttribute(
			'aria-current',
			'page'
		);
		// Every label stays on its one line.
		const labels = nav.locator('.label:visible');
		for (const label of await labels.all()) {
			const fits = await label.evaluate((el) => el.scrollWidth <= el.clientWidth);
			expect(fits).toBe(true);
		}
		if (info.project.name === ORDER[0]) {
			// Nothing has been added in the account yet but this walk's own goals, which come after.
			await expect(page.getByRole('link', { name: 'Add a goal' })).toBeVisible();
		}

		const name = `Phone ${tag}`;
		await addGoal(page, name, '450.00');
		await expect(goalCard(page, name)).toContainText(`${money(0)} saved of ${money(45000)}`);
		await expect(goalCard(page, name).getByTestId('goal-left')).toHaveText(`${money(45000)} left`);

		// A name that is missing, and an amount that is not one, stay beside their fields.
		await page.goto('/goals/new');
		await page.locator('#goal-target').fill('lots');
		await page.getByRole('button', { name: 'Save' }).click();
		await expect(page.locator('#goal-name-problem')).toContainText('Give the goal a name');
		await expect(page.locator('#goal-target-problem')).toBeVisible();
		await expect(page.locator('#goal-target')).toHaveValue('lots');

		// Edit: a new name and target.
		await openGoal(page, name);
		const renamed = `Tablet ${tag}`;
		await page.locator('#edit-name').fill(renamed);
		await page.locator('#edit-target').fill('600.00');
		await page.getByRole('button', { name: 'Save changes' }).click();
		await expect(page.getByRole('heading', { level: 1, name: renamed })).toBeVisible();
		await expect(page.getByTestId('goal-target')).toHaveText(money(60000));

		// Reached, then back to saving.
		await page.getByRole('button', { name: 'Mark it reached' }).click();
		await expect(page.getByTestId('goal-state')).toContainText('Reached');
		await page.goto('/goals');
		await expect(goalCard(page, renamed).getByTestId('goal-state')).toHaveText('Reached');
		await openGoal(page, renamed);
		await page.getByRole('button', { name: 'Back to saving for it' }).click();
		await expect(page.getByTestId('goal-left')).toHaveText(money(60000));

		await removeGoal(page, renamed);
	}
);

walks(
	'TSK-f32499',
	'a goal shows its ring, what is saved and left, and what to put in each payday',
	async ({ page, today, tag }) => {
		const name = `Trip ${tag}`;
		// Pay falls today and every 14 days: the paydays on the way to day 56 are 14, 28, 42 and 56, and
		// this paycheck makes five, so 1,200.00 is 240.00 each.
		const by = addDays(today, 56);
		await addGoal(page, name, '1,200.00', by);
		const card = goalCard(page, name);
		await expect(card.getByTestId('goal-per-payday')).toHaveText(
			`Put in ${money(24000)} each payday to reach it by ${dateText(by)}. That is 5 paydays.`
		);
		await expect(card.getByRole('img', { name: '0% saved' })).toBeVisible();

		await openGoal(page, name);
		await expect(page.getByTestId('goal-per-payday')).toContainText(`${money(24000)} each payday`);
		await expect(page.getByTestId('ring')).toHaveAttribute('data-percent', '0');
		await putIn(page, '300.00');
		await expect(page.getByTestId('goal-saved')).toHaveText(money(30000));
		await expect(page.getByTestId('goal-left')).toHaveText(money(90000));
		await expect(page.getByRole('img', { name: '25% saved' })).toBeVisible();
		// 900.00 over five paychecks.
		await expect(page.getByTestId('goal-per-payday')).toContainText(`${money(18000)} each payday`);

		// Without a date there is no per-payday line, and the ring is drawn all the same.
		await page.goto('/goals');
		await expect(goalCard(page, name).getByRole('img', { name: '25% saved' })).toBeVisible();
		await removeGoal(page, name);
	}
);

walks(
	'TSK-63f12e',
	'putting money in lowers the number; too much is refused and saves nothing',
	async ({ page, tag }) => {
		const name = `Car ${tag}`;
		await addGoal(page, name, '2,000.00');
		const before = await homeNumber(page);
		expect(before).toBeGreaterThan(25000);

		await openGoal(page, name);
		await expect(page.getByTestId('allowance')).toContainText(money(before));
		await putIn(page, '250.00');
		await expect(page.getByTestId('goal-saved')).toHaveText(money(25000));

		// Home: the number dropped by exactly that, and says how much went to goals.
		await page.goto('/');
		await expect(page.getByTestId('safe-to-spend')).toHaveText(money(before - 25000));
		await expect(page.getByTestId('goals-off')).toContainText(money(25000));

		// More than the number allows: refused in words, nothing saved, what was typed kept.
		await openGoal(page, name);
		await putIn(page, '999,999.00');
		await expect(page.locator('#deposit-problem')).toContainText(
			`That is more than your safe-to-spend number, ${money(before - 25000)}.`
		);
		await expect(page.locator('#deposit-amount')).toHaveValue('999,999.00');
		await expect(page.getByTestId('goal-saved')).toHaveText(money(25000));
		// Not an amount at all.
		await putIn(page, 'a lot');
		await expect(page.locator('#deposit-problem')).toBeVisible();
		await expect(page.getByTestId('goal-saved')).toHaveText(money(25000));
		expect(await homeNumber(page)).toBe(before - 25000);

		// Removing the goal gives the number back.
		await removeGoal(page, name);
		expect(await homeNumber(page)).toBe(before);
		await expect(page.getByTestId('goals-off')).toHaveCount(0);
	}
);

walks(
	'TSK-709934',
	'taking money out leaves the number alone; removing a deposit gives it back',
	async ({ page, tag }) => {
		const name = `Bike ${tag}`;
		await addGoal(page, name, '1,000.00');
		const before = await homeNumber(page);

		await openGoal(page, name);
		await putIn(page, '200.00');
		await expect(page.getByTestId('goal-saved')).toHaveText(money(20000));
		await takeOut(page, '50.00');
		await expect(page.getByTestId('goal-saved')).toHaveText(money(15000));
		// The number kept the whole 200.00 off: taking out does not give it back.
		expect(await homeNumber(page)).toBe(before - 20000);

		// More than is saved is refused in words.
		await openGoal(page, name);
		await takeOut(page, '500.00');
		await expect(page.locator('#withdraw-problem')).toContainText(
			`This goal has ${money(15000)} saved.`
		);
		await expect(page.getByTestId('goal-saved')).toHaveText(money(15000));

		// Newest first: the withdrawal, then the deposit.
		const entries = page.getByTestId('entry');
		await expect(entries).toHaveCount(2);
		await expect(entries.nth(0)).toHaveAttribute('data-kind', 'withdrawal');
		await expect(entries.nth(1)).toHaveAttribute('data-kind', 'deposit');

		// The deposit cannot go while money was taken out after it.
		await entries
			.nth(1)
			.getByRole('button', { name: /^Remove/ })
			.click();
		await expect(page.getByRole('alert')).toContainText('Money was taken out of this goal after');
		await expect(page.getByTestId('entry')).toHaveCount(2);

		// Remove the withdrawal, then the deposit: the number comes back.
		await page
			.getByTestId('entry')
			.nth(0)
			.getByRole('button', { name: /^Remove/ })
			.click();
		await expect(page.getByTestId('entry')).toHaveCount(1);
		await expect(page.getByTestId('goal-saved')).toHaveText(money(20000));
		await page
			.getByTestId('entry')
			.nth(0)
			.getByRole('button', { name: /^Remove/ })
			.click();
		await expect(page.getByTestId('entries-empty')).toBeVisible();
		expect(await homeNumber(page)).toBe(before);

		await removeGoal(page, name);
	}
);

walks(
	'TSK-d81d7f',
	'every goals page fits the screen and a deposit walks start to finish',
	async ({ page, tag }) => {
		const name = `Desk ${tag}`;
		const fits = async () => {
			const { scroll, client } = await page.evaluate(() => ({
				scroll: document.documentElement.scrollWidth,
				client: document.documentElement.clientWidth
			}));
			expect(scroll).toBeLessThanOrEqual(client);
		};
		await page.goto('/goals');
		await fits();
		await page.goto('/goals/new');
		await fits();
		await addGoal(page, name, '800.00', undefined);
		await fits();
		const before = await homeNumber(page);
		await openGoal(page, name);
		await fits();
		await putIn(page, '100.00');
		await expect(page.getByRole('status')).toContainText('Put in, and taken off your number');
		await expect(page.getByTestId('goal-saved')).toHaveText(money(10000));
		expect(await homeNumber(page)).toBe(before - 10000);
		await removeGoal(page, name);
		expect(await homeNumber(page)).toBe(before);
	}
);

/** A goal that is not there is a plain 404 page, never someone else's. */
walks('TSK-9c6982', 'an address that is no goal of theirs is not found', async ({ page }) => {
	for (const path of ['/goals/999999', '/goals/abc']) {
		const response = await page.goto(path);
		expect(response?.status()).toBe(404);
	}
});

// ---- Tags (ADR-0031, amended 2026-12-07) ----

/** The tags a form holds: the pills' hidden field with a script, the plain box without. */
async function tagsIn(scope: Locator): Promise<string[]> {
	const raw = await scope.locator('input[name="tags"]').inputValue();
	return raw
		.split(',')
		.map((n) => n.trim())
		.filter(Boolean);
}

/**
 * Sets a form's tags as a person does. With a script: takes every pill off with its ×, then types
 * each name and a comma, which makes it a pill. Without: types the names, commas between.
 */
async function setTags(scope: Locator, id: string, names: string[], script: boolean) {
	const field = scope.locator(`#${id}`);
	if (!script) {
		await field.fill(names.join(', '));
		return;
	}
	const takeOff = scope.getByRole('button', { name: /^Take off / });
	while ((await takeOff.count()) > 0) await takeOff.first().click();
	for (const name of names) {
		await field.pressSequentially(`${name},`);
		await expect(scope.getByTestId('tag-pill').last()).toContainText(name);
	}
	await expect(scope.getByTestId('tag-pill')).toHaveCount(names.length);
}

/** Opens the bill guided setup made, Rent, and its edit page; gives back the page's form. */
async function editRent(page: Page) {
	await page.goto('/schedule');
	await page.getByTestId('list-bill').getByRole('link', { name: 'Rent' }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Rent' })).toBeVisible();
	await page.getByRole('link', { name: 'Edit this bill' }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Edit this bill' })).toBeVisible();
	await page.waitForLoadState('networkidle');
	return page.locator('main form');
}

async function saveBill(page: Page, form: Locator) {
	await form.getByRole('button', { name: 'Save changes' }).click();
	await expect(page).toHaveURL(/\/schedule$/);
}

const tagRow = (page: Page, name: string) =>
	page.getByTestId('tags').getByRole('link').filter({ hasText: name });

/**
 * Opens a tag from Settings › Tags, as a person does: with a script in a box over the list, without
 * on its own page. Gives back where its forms are, and what its name field's id starts with.
 */
async function openTag(page: Page, name: string, script: boolean) {
	await page.goto('/settings/tags');
	if (script) await page.waitForLoadState('networkidle'); // a tap opens the box once hydrated
	await tagRow(page, name).click();
	if (!script) {
		await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
		return { forms: page.locator('main'), prefix: 'tag' };
	}
	const box = page.getByRole('dialog', { name: 'Change this tag' });
	await expect(box).toBeVisible();
	await expect(page).toHaveURL(/\/settings\/tags\/\d+$/);
	return { forms: box, prefix: 'change-tag' };
}

async function removeTag(page: Page, name: string, script: boolean) {
	const { forms } = await openTag(page, name, script);
	await forms.locator('details.confirm summary').click();
	await forms.getByRole('button', { name: 'Yes, remove it' }).click();
	await expect(page).toHaveURL(/\/settings\/tags$/);
	await expect(tagRow(page, name)).toHaveCount(0);
}

walks(
	'TSK-0f7eb8 TSK-66f65d',
	'a bill starts at General, keeps several tags, a new name becomes a tag, and none is General',
	async ({ page, tag }) => {
		const script = tag.endsWith('Js');
		const mine = `Pets ${tag}`;
		let box = await editRent(page);
		expect(await tagsIn(box)).toEqual(['General']);
		await setTags(box, 'item-tags', ['Home', mine], script);
		await saveBill(page, box);

		box = await editRent(page);
		expect(await tagsIn(box)).toEqual(['Home', mine]);
		if (script) await expect(box.getByTestId('tag-pill')).toHaveCount(2);

		// The new name is one of the person's tags now, on that one bill.
		await page.goto('/settings/tags');
		await expect(tagRow(page, mine)).toContainText('On 1 bill');

		// None at all saves as General.
		box = await editRent(page);
		await setTags(box, 'item-tags', [], script);
		await saveBill(page, box);
		box = await editRent(page);
		expect(await tagsIn(box)).toEqual(['General']);

		await removeTag(page, mine, script);
	}
);

walks(
	'TSK-2d61fd',
	'Settings › Tags shows where a tag is used; a rename and a removal reach the bill',
	async ({ page, tag }) => {
		const script = tag.endsWith('Js');
		const name = `Garage ${tag}`;
		const renamed = `Parking ${tag}`;
		let box = await editRent(page);
		await setTags(box, 'item-tags', ['Home', name], script);
		await saveBill(page, box);

		await page.goto('/settings/tags');
		await expect(tagRow(page, name)).toContainText('On 1 bill');
		const tagForms = await openTag(page, name, script);
		await tagForms.forms.locator(`#${tagForms.prefix}-name`).fill(renamed);
		await tagForms.forms.getByRole('button', { name: 'Save', exact: true }).click();
		await expect(page).toHaveURL(/\/settings\/tags$/);
		await expect(tagRow(page, renamed)).toContainText('On 1 bill');

		box = await editRent(page);
		expect(await tagsIn(box)).toEqual(['Home', renamed]);

		// Removed, it comes off the bill, which keeps its other tag.
		const { forms } = await openTag(page, renamed, script);
		await forms.locator('details.confirm summary').click();
		await expect(forms.getByTestId('remove-effect')).toContainText('keep their other tags');
		await forms.getByRole('button', { name: 'Yes, remove it' }).click();
		await expect(page).toHaveURL(/\/settings\/tags$/);
		await expect(tagRow(page, renamed)).toHaveCount(0);
		box = await editRent(page);
		expect(await tagsIn(box)).toEqual(['Home']);

		await setTags(box, 'item-tags', [], script);
		await saveBill(page, box);
	}
);

walks(
	'TSK-7f2e98',
	'an expense is logged with tags in a box that fits the screen, and the next starts at them',
	async ({ page, tag }) => {
		const script = tag.endsWith('Js');
		const treat = `Treats ${tag}`;
		const note = `Lunch ${tag}`;
		// Measured still, not while it slides in.
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.goto('/');
		await page.waitForLoadState('networkidle');
		let box = await openExpenseBox(page);

		// One screen: the box is all in view, nothing in it scrolls, and the tag field is as wide as
		// the amount.
		const view = page.viewportSize()!;
		const edge = (await box.boundingBox())!;
		expect(edge.y).toBeGreaterThanOrEqual(0);
		expect(edge.y + edge.height).toBeLessThanOrEqual(view.height + 1);
		expect(await box.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
		const amountWidth = (await box.locator('#expense-amount').boundingBox())!.width;
		const tagsBox = script
			? box.locator('#expense-tags').locator('..')
			: box.locator('#expense-tags');
		expect(Math.abs((await tagsBox.boundingBox())!.width - amountWidth)).toBeLessThanOrEqual(1);

		await box.getByLabel('Amount', { exact: true }).fill('4.25');
		await box.getByLabel(/^What was it for\?/).fill(note);
		await setTags(box, 'expense-tags', ['Food', treat], script);
		await box.getByRole('button', { name: 'Add', exact: true }).click();
		await expect(page.getByRole('status').filter({ hasText: 'Expense added.' })).toBeVisible();
		await expect(page).toHaveURL(/\/$/);

		// The next starts at the tags of this one.
		box = await openExpenseBox(page);
		expect(await tagsIn(box)).toEqual(['Food', treat]);

		// The list shows them, and so does the expense opened from it: in a box over the list with a
		// script, on its own page without.
		await page.goto('/expenses');
		const row = page.locator('a.row').filter({ hasText: note });
		await expect(row.getByTestId('expense-tags')).toHaveText(`Food, ${treat}`);
		if (script) await page.waitForLoadState('networkidle'); // a tap opens the box once hydrated
		await row.click();
		const expense = script
			? page.getByRole('dialog', { name: 'Change this expense' })
			: page.locator('main');
		const tagsId = script ? '#change-tags' : '#expense-tags';
		expect(await tagsIn(expense.locator('form').filter({ has: page.locator(tagsId) }))).toEqual([
			'Food',
			treat
		]);

		await expense.getByText('Remove this expense', { exact: true }).click();
		await expense.getByRole('button', { name: 'Yes, remove it' }).click();
		// Removed in the box, the list loads again; on its own page, it goes Home.
		await expect(page).toHaveURL(script ? /\/expenses$/ : /\/$/);
		await removeTag(page, treat, script);
	}
);
