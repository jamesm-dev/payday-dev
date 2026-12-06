import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import {
	expect,
	test,
	type BrowserContextOptions,
	type Locator,
	type Page,
	untilStarted
} from './support/test.ts';
import { addDays, type CalDate } from '../src/lib/domain/dates.ts';
import { parseMinor, type Minor } from '../src/lib/domain/money.ts';
import { safeToSpend } from '../src/lib/domain/safeToSpend.ts';
import type { Item } from '../src/lib/domain/schedule.ts';
import { moneyText } from '../src/lib/format.ts';
import { checkNewItem } from '../src/lib/server/money/validate.ts';
import { SIGNED_OUT } from './support/auth.ts';
import { JOURNEY_TIME_ZONE, todayNow } from './support/household.ts';
import { newAddress, newEmail, PARTS_PERSON, signUp } from './support/people.ts';

/*
 * Phase 14, TSK-08d8cd (ADR-0034): the owner's own example, 15,000 and 7,500, walked in a browser at
 * iPhone, Android and laptop sizes, each with JavaScript and without. Six walks, ONE account: a
 * sign-up costs one of the site's 30 an hour and the rest of the suite leaves room for one more, not
 * six. The first project (parts-iphone) signs a person up, sets up their household and saves the
 * session; parts-android and parts-laptop run after it and carry on in that same account. Each
 * walk has a bill of its own, so they do not step on each other.
 *
 * The household: pay every two weeks that falls on today, and six bills of 15,000.00 every two
 * weeks. Bill k fell due 2k-1 days ago, so the next one is ahead of today and before the next
 * payday, and a balance 2k days old has bills 1..k due since it and no others.
 *
 * The test server runs on the real clock and cannot be moved, so the example is walked in two halves
 * (the engine's unit tests cover the exact sequence of an early part, then the rest left unpaid):
 *  1. Paid early in part: the next payment, 15,000.00, takes 7,500.00 early. It reads "7,500.00 left
 *     of 15,000.00" on the plan and the home screen; more than is left is refused in words that keep
 *     what was typed; Take off puts it back.
 *  2. Not paid, carried: the payment that is already due is answered "Paid part" 7,500.00 at the
 *     payday update. The next one reads "15,000.00 + 7,500.00 unpaid from <day>" on the plan and the
 *     home screen, and the number holds back the whole 22,500.00 (7,500.00 less to spend than with
 *     nothing unpaid). A payday update also asks again about the bills an earlier walk answered
 *     (its balance is older); they get the same answer, so what they carry is counted once.
 */
test.use({ storageState: SIGNED_OUT, locale: 'en-US', timezoneId: JOURNEY_TIME_ZONE });

const CURRENCY = 'USD';
const money = (n: number) => moneyText(n, CURRENCY);
const BALANCE = '1,000,000.00';
const RENT = '15,000.00';
const PART = '7,500.00';

/** One bill for each walk, in the order the walks run; names that do not start alike. */
const NAMES = ['Rent', 'Studio', 'Garage', 'Office', 'Parking', 'Storage'];
/** Bill k (1-based) fell due 2k-1 days ago. */
const dueOf = (today: CalDate, k: number) => addDays(today, -(2 * k - 1));

/** Where the first project leaves the session and the day it set the household up. */
const ACCOUNT = 'test-results/parts-account.json';

const SHORT_MONTHS = [
	'Jan',
	'Feb',
	'Mar',
	'Apr',
	'May',
	'Jun',
	'Jul',
	'Aug',
	'Sep',
	'Oct',
	'Nov',
	'Dec'
];
/** "Dec 3", with the year only when it is not this one: how "unpaid from Dec 3" names a day. */
const shortDay = (date: CalDate, today: CalDate) => {
	const [y, m, d] = date.split('-').map(Number);
	return `${SHORT_MONTHS[m - 1]} ${d}${y === Number(today.slice(0, 4)) ? '' : ` ${y}`}`;
};

/** The household as the app stores it after setup, for the engine's number. */
function household(today: CalDate): Item[] {
	const forms: [Parameters<typeof checkNewItem>[0], Record<string, unknown>][] = [
		['income', { name: 'Pay', amount: '18,000.00', repeat: 'every14', date: today }],
		...NAMES.map(
			(name, i) =>
				['bill', { name, amount: RENT, repeat: 'every14', date: dueOf(today, i + 1) }] as [
					Parameters<typeof checkNewItem>[0],
					Record<string, unknown>
				]
		)
	];
	return forms.map(([kind, form], i) => {
		const checked = checkNewItem(kind, form, today);
		if (!checked.ok)
			throw new Error(`Test household is invalid: ${JSON.stringify(checked.problems)}`);
		return { ...checked.value, id: String(i + 1) } as Item;
	});
}

/** The number with nothing unpaid: every bill's next payment held back whole. */
const numberWith = (today: CalDate) =>
	safeToSpend({
		items: household(today),
		overrides: [],
		balance: parseMinor(BALANCE) as Minor,
		balanceAsOf: today,
		today
	}).amount;

/**
 * Signs up, then guided setup: pay today, a balance, the six bills, no loans. Returns the email and
 * the recovery codes, which confirm-box.e2e.ts signs in with once these walks are done.
 */
async function newPersonWithBills(page: Page, today: CalDate) {
	const email = newEmail();
	const codes = await signUp(page, { email, address: newAddress() });
	await page.getByRole('link', { name: "I've saved these" }).click();
	// With a script the link goes on to a "Not now" offer of a device; without one it goes straight on.
	const notNow = page.getByRole('button', { name: 'Not now' });
	const welcome = page.getByRole('heading', { name: "Let's set up Payday" });
	await notNow.or(welcome).first().waitFor();
	if (await notNow.isVisible()) await notNow.click();
	await expect(page).toHaveURL(/\/setup$/);
	await page.waitForLoadState('networkidle');
	await page.getByRole('button', { name: 'Start' }).click();

	await expect(page.getByRole('heading', { name: 'Your currency and time zone' })).toBeVisible();
	await page.waitForLoadState('networkidle');
	await page.getByLabel('Currency').selectOption(CURRENCY);
	await page.getByLabel('Time zone').selectOption(JOURNEY_TIME_ZONE);
	await page.getByRole('button', { name: 'Continue' }).click();

	await expect(page.getByRole('heading', { name: 'Your pay' })).toBeVisible();
	await page.waitForLoadState('networkidle');
	await page.getByLabel('Pay each payday').fill('18,000.00');
	await page.getByRole('radio', { name: 'Every two weeks' }).check();
	await page.getByLabel('Your last or next payday').fill(today);
	await page.getByRole('button', { name: 'Continue' }).click();

	await expect(page.getByRole('heading', { name: 'What is in your account today?' })).toBeVisible();
	await page.waitForLoadState('networkidle');
	await page.getByLabel('Balance', { exact: true }).fill(BALANCE);
	await page.getByRole('button', { name: 'Continue' }).click();

	await expect(page.getByRole('heading', { name: 'Your bills' })).toBeVisible();
	await page.waitForLoadState('networkidle');
	for (const [i, name] of NAMES.entries()) {
		await page.getByLabel('What is it called?').fill(name);
		await page.getByLabel('How much is each payment?').fill(RENT);
		await page.getByRole('radio', { name: 'Every 2 weeks' }).check();
		await page.getByLabel('Date of the next payment').fill(dueOf(today, i + 1));
		const last = i === NAMES.length - 1;
		await page.getByRole('button', { name: last ? "That's all" : 'Add another' }).click();
		if (!last) await expect(page.getByTestId('added')).toContainText(name);
	}

	await expect(page.getByRole('heading', { name: 'Loan payments' })).toBeVisible();
	await page.waitForLoadState('networkidle');
	await page.getByRole('button', { name: "That's all" }).click();
	await expect(page.getByRole('heading', { name: "You're all set" })).toBeVisible();
	await page.getByRole('button', { name: 'Open Payday' }).click();
	// Without a script this is a plain form post: wait for the home screen, not the last step's number.
	await expect(page).toHaveURL(/\/$/);
	await expect(page.getByTestId('safe-to-spend')).toBeVisible();
	return { email, codes: codes.map((c) => c.trim()) };
}

/** Opens the update-balance form on the home screen and saves a balance. */
async function saveBalance(page: Page, amount: string, asOf: CalDate) {
	await page.goto('/');
	await page.waitForLoadState('networkidle');
	const form = page.locator('#update-balance');
	if (!(await form.evaluate((el: HTMLDetailsElement) => el.open))) {
		await form.locator('summary').click();
	}
	await form.getByLabel('Balance in your account').fill(amount);
	await form.getByLabel('True on').fill(asOf);
	const saved = page.waitForResponse(
		(r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/'
	);
	await form.getByRole('button', { name: 'Save balance' }).click();
	await saved;
	await expect(page.getByTestId('based-on')).toBeVisible();
}

/**
 * One payment's row on the plan's first paycheck (the pay that falls on today). A row starts with its
 * check mark, so its text starts with the space after it, then the name.
 */
const planRow = (page: Page, name: string): Locator =>
	page
		.getByTestId('paycheck')
		.first()
		.getByRole('listitem')
		.filter({ hasText: new RegExp(`^\\s*${name}`) });

const homeRow = (page: Page, name: string): Locator =>
	page
		.getByTestId('reserved')
		.getByRole('listitem')
		.filter({ hasText: new RegExp(`^\\s*${name}`) });

const LEFT = `${money(parseMinor(PART))} left of ${money(parseMinor(RENT))}`;

/**
 * The Paid early box for one payment on the plan: the same box as on Home. The Plan runs a script:
 * whatever is typed before it has started is put back as the page had it, so it waits for that.
 */
async function openBox(page: Page, name: string) {
	await untilStarted(page);
	await planRow(page, name)
		.getByRole('button', { name: new RegExp(`^Paid early: ${name}, `) })
		.click();
	const box = page.getByRole('dialog', { name: `Paid early: ${name}` });
	await expect(box).toBeVisible();
	await untilStarted(page);
	return box;
}

/** Half 1 on one payment: part paid early, refused when too much, taken off. `number` is what the home screen holds. */
async function paidEarlyInPart(page: Page, name: string, number: number) {
	await page.goto('/plan');
	await expect(planRow(page, name)).toHaveCount(1);
	await expect(planRow(page, name).getByTestId('line-note')).toHaveCount(0);

	// The box offers the whole 15,000.00, ticked, or half, 7,500.00, or another amount.
	let box = await openBox(page, name);
	await expect(box.getByRole('radio', { name: /^Full/ })).toBeChecked();
	await expect(
		box.locator('label', { has: page.getByRole('radio', { name: /^Full/ }) })
	).toContainText(money(parseMinor(RENT)));
	await expect(
		box.locator('label', { has: page.getByRole('radio', { name: /^Half/ }) })
	).toContainText(money(parseMinor(PART)));

	// More than the whole is refused in words, and the box keeps what was typed.
	await box.getByRole('radio', { name: 'Another amount' }).check();
	await box.getByLabel('Amount you paid').fill('16,000.00');
	await box.getByRole('button', { name: 'Pay' }).click();
	box = page.getByRole('dialog', { name: `Paid early: ${name}` });
	await expect(box.getByRole('alert')).toContainText(
		`That is more than is left (${money(parseMinor(RENT))}).`
	);
	// The refusal is a new page: typing before its script starts would be put back as it came.
	await untilStarted(page);
	await expect(box.getByRole('radio', { name: 'Another amount' })).toBeChecked();
	await expect(box.getByLabel('Amount you paid')).toHaveValue('16,000.00');

	// 7,500.00 of 15,000.00: a part, listed with Take off, and the payment says what is left.
	await box.getByLabel('Amount you paid').fill(PART);
	await box.getByRole('button', { name: 'Pay' }).click();
	await expect(planRow(page, name).getByTestId('line-note')).toHaveText(LEFT);
	await expect(planRow(page, name)).toContainText(`Paid ${money(parseMinor(PART))} early on`);
	await expect(planRow(page, name).locator('.check')).toHaveClass(/\bpart\b/);
	// Opened again, the whole is what is left now.
	box = await openBox(page, name);
	await expect(
		box.locator('label', { has: page.getByRole('radio', { name: /^Full/ }) })
	).toContainText(money(parseMinor(PART)));
	await box.getByRole('link', { name: 'Close' }).click();
	await expect(page.getByRole('dialog', { name: `Paid early: ${name}` })).toBeHidden();

	// The same on the home screen, before the next payday; the number is the same.
	await page.goto('/');
	await expect(homeRow(page, name).getByTestId('line-note')).toHaveText(LEFT);
	await expect(page.getByTestId('safe-to-spend')).toHaveText(money(number));
	await expect(page.getByTestId('parts-paid')).toContainText(money(parseMinor(PART)));

	// Take off puts it back: the whole 15,000.00 again, no note, no part.
	await page.goto('/plan');
	await planRow(page, name)
		.getByRole('button', { name: new RegExp(`^Take off .*: ${name}, `) })
		.click();
	await expect(planRow(page, name).getByTestId('line-note')).toHaveCount(0);
	await expect(planRow(page, name).getByRole('button', { name: /^Take off / })).toHaveCount(0);
	await expect(planRow(page, name).locator('.check')).toHaveClass(/\bdue\b/);
	await page.goto('/');
	await expect(homeRow(page, name).getByTestId('line-note')).toHaveCount(0);
	await expect(page.getByTestId('safe-to-spend')).toHaveText(money(number));
}

/**
 * Half 2 on one payment: the balance is `daysBack` days old, the payment due since is answered "Paid
 * part" 7,500.00, and the next one says what came with it. `dueOn` is the day it fell due, `number`
 * what the home screen should hold after the answer.
 */
async function unpaidCarries(
	page: Page,
	name: string,
	today: CalDate,
	daysBack: number,
	dueOn: CalDate,
	number: number,
	again: string[] = []
) {
	await saveBalance(page, BALANCE, addDays(today, -daysBack));
	await page.goto('/checkin');
	await page.getByRole('button', { name: 'Start my payday update', exact: true }).click();
	await expect(page.getByTestId('progress')).toHaveText('Step 1 of 5');
	await page.getByRole('button', { name: 'Next', exact: true }).click();
	await page.getByLabel('Balance in your account').fill(BALANCE);
	await page.getByRole('button', { name: 'Next', exact: true }).click();
	await page.getByRole('button', { name: 'Next', exact: true }).click();
	await expect(page.getByTestId('progress')).toHaveText('Step 4 of 5');
	// Every payment due since the balance is asked, one already answered at the first update too:
	// each gets the same answer, so what it carries is counted once.
	const rows = page.getByTestId('payment');
	await expect(rows).toHaveCount(1 + again.length);
	await expect(rows.filter({ hasText: name })).toContainText(money(parseMinor(RENT)));
	for (const row of await rows.all()) {
		await row.getByRole('radio', { name: 'Paid part' }).check();
		await row.getByLabel('How much did you pay?').fill(PART);
	}
	await page.getByRole('button', { name: 'Next', exact: true }).click();
	await expect(page.getByTestId('progress')).toHaveText('Step 5 of 5');
	await page.getByRole('button', { name: 'Save my payday update' }).click();
	await expect(page).toHaveURL(/\/checkin\/done$/);

	// The next one says what came with it, on the plan and on the home screen.
	const carried = `${money(parseMinor(RENT))} + ${money(parseMinor(PART))} unpaid from ${shortDay(dueOn, today)}`;
	await page.goto('/plan');
	await expect(planRow(page, name).getByTestId('line-note')).toHaveText(carried);
	await page.goto('/');
	await expect(homeRow(page, name).getByTestId('line-note')).toHaveText(carried);
	await expect(homeRow(page, name).locator('.money')).toHaveText(
		money(parseMinor(RENT) + parseMinor(PART))
	);

	// The number holds back the whole 22,500.00: 7,500.00 less to spend than with nothing unpaid.
	await expect(page.getByTestId('safe-to-spend')).toHaveText(money(number));
}

/** The three projects in the order they run; the first one makes the account. */
type SavedSession = Exclude<BrowserContextOptions['storageState'], string | undefined>;

const ORDER = ['parts-iphone', 'parts-android', 'parts-laptop'];

test('TSK-08d8cd part paid early reads 7,500.00 left of 15,000.00, and an unpaid 7,500.00 comes with the next payment, with and without JavaScript', async ({
	page,
	browser
}, info) => {
	test.setTimeout(300_000);
	const at = ORDER.indexOf(info.project.name);
	expect(at, `${info.project.name} is one of the parts projects`).toBeGreaterThanOrEqual(0);
	const part = parseMinor(PART);

	// The account: made by the first project, carried on by the others.
	let today: CalDate;
	if (at === 0) {
		today = todayNow();
		const person = await newPersonWithBills(page, today);
		mkdirSync(dirname(ACCOUNT), { recursive: true });
		await page.context().storageState({ path: ACCOUNT });
		writeDay(today);
		writeFileSync(PARTS_PERSON, JSON.stringify(person));
	} else {
		expect(existsSync(ACCOUNT), 'parts-iphone left the account to carry on in').toBe(true);
		today = readDay();
		expect(todayNow(), 'the day the household was made').toBe(today);
	}
	const start = numberWith(today);

	// A walk in a browser of its own: `script` says whether JavaScript is on. Bill k is the walk's own;
	// the bills of the walks before it already carry 7,500.00 each.
	const walk = async (k: number, script: boolean) => {
		const name = NAMES[k - 1];
		const context = await browser.newContext({
			...info.project.use,
			locale: 'en-US',
			timezoneId: JOURNEY_TIME_ZONE,
			javaScriptEnabled: script,
			storageState: savedSession()
		});
		const tab = await context.newPage();
		await tab.goto('/');
		const before = start - part * (k - 1);
		await expect(tab.getByTestId('safe-to-spend')).toHaveText(money(before));
		await paidEarlyInPart(tab, name, before);
		await unpaidCarries(
			tab,
			name,
			today,
			2 * k,
			dueOf(today, k),
			before - part,
			NAMES.slice(0, k - 1)
		);
		await context.close();
	};
	await test.step('with JavaScript', () => walk(2 * at + 1, true));
	await test.step('without JavaScript', () => walk(2 * at + 2, false));
});

/**
 * The session the first project saved, for any browser. WebKit writes its cookies as SameSite=None
 * without Secure (the test server is plain http), which Chromium refuses to keep: make them Lax.
 */
function savedSession() {
	const saved = JSON.parse(readFileSync(ACCOUNT, 'utf8')) as SavedSession;
	for (const cookie of saved.cookies) {
		if (cookie.sameSite === 'None' && !cookie.secure) cookie.sameSite = 'Lax';
	}
	return saved;
}

/** The day the household was set up, kept beside the session. */
function writeDay(day: CalDate) {
	writeFileSync(`${ACCOUNT}.day`, day);
}
function readDay(): CalDate {
	return readFileSync(`${ACCOUNT}.day`, 'utf8') as CalDate;
}
