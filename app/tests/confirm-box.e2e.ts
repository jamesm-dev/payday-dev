import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import {
	expect,
	test,
	untilStarted,
	type Browser,
	type Page,
	type TestInfo
} from './support/test.ts';
import { openPasswordStep, SIGNED_OUT } from './support/auth.ts';
import { newAddress, newEmail, PARTS_PERSON, PEOPLE_PASSWORD } from './support/people.ts';

/*
 * The "Confirm it is you" box and the "Change your email" box (#lib/auth/ConfirmItIsYou.svelte, and
 * Settings > Security). No task id fits them yet, so the tests carry none: they are a change to the
 * step-up of the sign-in epics, asked for by the owner on 2026-12-07.
 *
 * A session that has just signed in with a password counts as confirmed for 5 minutes, and a
 * sign-up does too. A sign-in with a recovery code does not, so each test signs a person in with one
 * of their codes: that session has to confirm itself first.
 *
 * The person is the one parts.e2e.ts made, once its walks are done (confirm-phone, then
 * confirm-laptop, run after parts-laptop): every project shares one server, which allows 30 new
 * accounts an hour (SIGN_UP_PER_SITE), and the people-* tests need nearly all of them. Each test
 * takes the next of the ten codes and keeps the email current in PARTS_PERSON, so the tests run in
 * order, in one worker. One account may change its email only 3 times an hour, so the email tests
 * make exactly 3 changes between them.
 */
test.use({ storageState: SIGNED_OUT });
test.describe.configure({ mode: 'serial' });

type Person = { email: string; codes: string[] };

function readPerson(): Person {
	expect(existsSync(PARTS_PERSON), 'parts-iphone left its person to sign in as').toBe(true);
	return JSON.parse(readFileSync(PARTS_PERSON, 'utf8')) as Person;
}
const writePerson = (who: Person) => writeFileSync(PARTS_PERSON, JSON.stringify(who));
/** The email changed: the next sign-in uses the new one. */
const emailChanged = (email: string) => writePerson({ ...readPerson(), email });

/** The person on a new, unconfirmed session of their own, and a copy of its cookies. */
async function unconfirmed(browser: Browser, baseURL: string, info: TestInfo) {
	const who = readPerson();
	const code = who.codes.shift();
	if (!code) throw new Error('No recovery code left for this person');
	writePerson(who);
	const { email } = who;
	const headers = { 'x-forwarded-proto': 'http', 'x-forwarded-for': newAddress() };

	const context = await browser.newContext({
		...info.project.use,
		serviceWorkers: 'block',
		baseURL,
		storageState: SIGNED_OUT,
		extraHTTPHeaders: headers
	});
	const page = await context.newPage();
	await openPasswordStep(page, email);
	await page.getByText('Use a recovery code').click();
	await page.getByLabel('Recovery code').fill(code);
	await page.getByRole('button', { name: 'Sign in with recovery code' }).click();
	await expect(page).toHaveURL(/\/settings\/security\/password/);
	return { context, page, email, headers, state: await context.storageState() };
}

const box = (page: Page) => page.getByRole('dialog', { name: 'Confirm it is you' });
const ask = (page: Page) => page.getByRole('link', { name: 'Confirm it is you' });
const emailBox = (page: Page) => page.getByRole('dialog', { name: 'Change your email' });

test.describe('the "Confirm it is you" box opens on the page that needs it', () => {
	test('it opens in place, shows a wrong password inside, and leaves you where you were', async ({
		browser,
		baseURL
	}, info) => {
		const person = await unconfirmed(browser, baseURL!, info);
		const page = person.page;
		await page.goto('/settings/account');
		await page.waitForLoadState('networkidle');
		await expect(box(page)).toBeHidden();

		// It opens over this page: nobody is sent to the security page.
		await ask(page).click();
		await expect(box(page)).toBeVisible();
		await expect(page).toHaveURL(/\/settings\/account/);

		// Escape and the back button both close it.
		await page.keyboard.press('Escape');
		await expect(box(page)).toBeHidden();
		await ask(page).click();
		await expect(box(page)).toBeVisible();
		await page.goBack();
		await expect(box(page)).toBeHidden();
		await expect(page).toHaveURL(/\/settings\/account$/);

		// A wrong password is answered inside the box, which stays open on the same page.
		await ask(page).click();
		await box(page).getByLabel('Password', { exact: true }).fill('not the password at all');
		await box(page).getByRole('button', { name: 'Confirm with your password' }).click();
		await expect(box(page).getByRole('alert')).toContainText('That password is not right.');
		await expect(box(page)).toBeVisible();
		await expect(page).toHaveURL(/\/settings\/account/);

		// The right one closes it, on the same page, which now knows it is confirmed.
		await box(page).getByLabel('Password', { exact: true }).fill(PEOPLE_PASSWORD);
		await box(page).getByRole('button', { name: 'Confirm with your password' }).click();
		await expect(box(page)).toBeHidden();
		await expect(page).toHaveURL(/\/settings\/account$/);
		await expect(ask(page)).toHaveCount(0);
		await person.context.close();
	});

	test('the same, with JavaScript off: a page of its own, the reason in the box, then back', async ({
		browser,
		baseURL
	}, info) => {
		const person = await unconfirmed(browser, baseURL!, info);
		const quiet = await browser.newContext({
			...info.project.use,
			javaScriptEnabled: false,
			serviceWorkers: 'block',
			baseURL,
			storageState: person.state,
			extraHTTPHeaders: person.headers
		});
		await person.context.close();
		const page = await quiet.newPage();
		await page.goto('/settings/backup');
		await expect(box(page)).toBeHidden();

		await ask(page).first().click();
		await expect(page).toHaveURL(/\/settings\/backup\?confirm$/);
		await expect(box(page)).toBeVisible();

		await box(page).getByLabel('Password', { exact: true }).fill('not the password at all');
		await box(page).getByRole('button', { name: 'Confirm with your password' }).click();
		await expect(page).toHaveURL(/\/settings\/backup\?confirm=wrong$/);
		await expect(box(page)).toBeVisible();
		await expect(box(page).getByRole('alert')).toContainText('That password is not right.');

		await box(page).getByLabel('Password', { exact: true }).fill(PEOPLE_PASSWORD);
		await box(page).getByRole('button', { name: 'Confirm with your password' }).click();
		await expect(page).toHaveURL(/\/settings\/backup$/);
		await expect(box(page)).toBeHidden();
		await expect(page.getByRole('link', { name: 'Download a full backup' })).toBeVisible();
		await quiet.close();
	});

	test('the address cannot send anyone off the site', async ({ browser, baseURL }, info) => {
		const person = await unconfirmed(browser, baseURL!, info);
		const page = person.page;
		await page.goto('/settings/security');
		await page.waitForLoadState('networkidle');
		// A plain form post, as a page without a script sends it: asked for JSON (any type, `*/*`),
		// SvelteKit answers 200 with the redirect inside instead.
		const response = await page.request.post('/settings/security?/confirm', {
			form: { password: PEOPLE_PASSWORD, next: '//evil.example/steal' },
			headers: { origin: new URL(page.url()).origin, accept: 'text/html' },
			maxRedirects: 0
		});
		expect(response.status()).toBe(303);
		expect(response.headers().location).toBe('/');
		await person.context.close();
	});
});

test.describe('the "Change your email" box opens from the pencil on the "How you sign in" card', () => {
	test('it opens, keeps what was typed when refused, and saves with the password', async ({
		browser,
		baseURL
	}, info) => {
		const person = await unconfirmed(browser, baseURL!, info);
		const page = person.page;
		await page.goto('/settings/security');
		await page.waitForLoadState('networkidle');
		await expect(emailBox(page)).toBeHidden();
		await expect(page.getByTestId('owner-email')).toHaveText(person.email);

		const pencil = page.getByRole('button', { name: 'Change your email' });
		await expect(pencil).toHaveAttribute('aria-haspopup', 'dialog');
		await pencil.click();
		await expect(emailBox(page)).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(emailBox(page)).toBeHidden();

		// Refused: the box stays open with the reason and what was typed.
		await pencil.click();
		const typed = emailBox(page).getByLabel('New email', { exact: true });
		await typed.fill('nobody@');
		await typed.evaluate((el) => {
			(el as HTMLInputElement).type = 'text';
		});
		await emailBox(page).getByLabel('Your password, to confirm it is you').fill(PEOPLE_PASSWORD);
		await emailBox(page).getByRole('button', { name: 'Change email' }).click();
		await expect(emailBox(page).getByRole('alert')).toContainText('@');
		await expect(emailBox(page).getByLabel('New email', { exact: true })).toHaveValue('nobody@');
		// The refusal is a new page. Typed before its script starts, the email is put back to the
		// refused one as it starts (WebKit), and the browser will not send that.
		await untilStarted(page);

		// Corrected, it saves, and the box is closed.
		const fresh = newEmail();
		await emailBox(page).getByLabel('New email', { exact: true }).fill(fresh);
		await emailBox(page).getByLabel('Your password, to confirm it is you').fill(PEOPLE_PASSWORD);
		await emailBox(page).getByRole('button', { name: 'Change email' }).click();
		await expect(emailBox(page)).toBeHidden();
		await expect(page.getByTestId('owner-email')).toHaveText(fresh);
		emailChanged(fresh);
		await person.context.close();
	});

	test('the same, with JavaScript off, through ?email', async ({ browser, baseURL }, info) => {
		// One account makes every change here, and an account may change its email 3 times an hour
		// (EMAIL_CHANGES_PER_ACCOUNT): with a script on both, this one is the third. Without a script
		// the page is the server's own HTML, the same in every browser, so the laptop is enough.
		test.skip(
			info.project.name === 'confirm-phone',
			'the account has 3 email changes an hour; the laptop covers the page without a script'
		);
		const person = await unconfirmed(browser, baseURL!, info);
		const quiet = await browser.newContext({
			...info.project.use,
			javaScriptEnabled: false,
			serviceWorkers: 'block',
			baseURL,
			storageState: person.state,
			extraHTTPHeaders: person.headers
		});
		await person.context.close();
		const page = await quiet.newPage();
		await page.goto('/settings/security');
		await expect(emailBox(page)).toBeHidden();

		await page.getByRole('button', { name: 'Change your email' }).click();
		await expect(page).toHaveURL(/\/settings\/security\?email=?$/);
		await expect(emailBox(page)).toBeVisible();

		// A wrong password: the box comes back open with the reason and the email that was typed.
		const fresh = newEmail();
		await emailBox(page).getByLabel('New email', { exact: true }).fill(fresh);
		await emailBox(page).getByLabel('Your password, to confirm it is you').fill('not it at all');
		await emailBox(page).getByRole('button', { name: 'Change email' }).click();
		await expect(emailBox(page)).toBeVisible();
		await expect(emailBox(page).getByRole('alert')).toContainText('That password is not right.');
		await expect(emailBox(page).getByLabel('New email', { exact: true })).toHaveValue(fresh);

		await emailBox(page).getByLabel('Your password, to confirm it is you').fill(PEOPLE_PASSWORD);
		await emailBox(page).getByRole('button', { name: 'Change email' }).click();
		await expect(emailBox(page)).toBeHidden();
		await expect(page.getByTestId('owner-email')).toHaveText(fresh);
		emailChanged(fresh);
		await quiet.close();
	});
});
