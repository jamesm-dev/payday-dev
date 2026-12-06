import { expect, test } from './support/test.ts';
import {
	openPasswordStep,
	OWNER_EMAIL,
	OWNER_PASSWORD,
	SIGNED_OUT,
	signInWithPassword
} from './support/auth.ts';
import { randomBytes } from 'node:crypto';

/*
 * Phase 13, email first (ADR-0030, TSK-b04b9c, TSK-c34f6f, TSK-ca957b, TSK-620e05): /signin starts with
 * the email. It runs in the three read-only projects (iPhone, Android and laptop), each from its own
 * client address, as the shared owner, who is the one account that already exists. Nothing here makes
 * an account: sign-ups are in people-signin-email.e2e.ts. The email-check limit has a few places
 * (30 an hour per address, and a sign-in gives its place back), so each test checks at most a few.
 */
test.use({ storageState: SIGNED_OUT });

const REMEMBERED = /^(__Host-)?payday-email$/;
const WRONG = 'That email or password is not right.';

test.describe('TSK-b04b9c TSK-620e05 the email step', () => {
	test('asks only for the email, then asks the owner for the password with the email locked', async ({
		page
	}) => {
		await page.goto('/signin');
		await page.waitForLoadState('networkidle');
		await expect(page.getByLabel('Email', { exact: true })).toBeEditable();
		await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeVisible();
		await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0);
		await expect(page.getByLabel('New password', { exact: true })).toHaveCount(0);
		await expect(page.getByRole('button', { name: 'Create your password' })).toHaveCount(0);

		// Any case and stray spaces: the email is the same one.
		await openPasswordStep(page, `  ${OWNER_EMAIL.toUpperCase()}  `, null);
		const email = page.getByLabel('Email', { exact: true });
		await expect(email).toHaveValue(OWNER_EMAIL);
		// Locked, not disabled: still sent, and a password manager still sees the username.
		await expect(email).toHaveAttribute('readonly', '');
		await expect(email).not.toBeDisabled();
		await expect(email).toHaveAttribute('autocomplete', 'username');
		await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute(
			'autocomplete',
			'current-password'
		);
		// The pencil: a real, named button, at least 44 by 44 pixels.
		const change = page.getByRole('button', { name: 'Change email' });
		const box = (await change.boundingBox())!;
		expect(box.width).toBeGreaterThanOrEqual(44);
		expect(box.height).toBeGreaterThanOrEqual(44);
		await expect(page.getByText('Forgot your password? Use a recovery code')).toBeVisible();
	});

	test('a blank or malformed email posted by hand is refused in plain words', async ({
		request,
		baseURL
	}) => {
		const origin = new URL(baseURL!).origin;
		const post = (email: string) =>
			request.post('/signin?/email', { form: { email }, headers: { origin } });
		const blank = await post('   ');
		expect(blank.status()).toBe(400);
		expect(await blank.text()).toContain('Enter your email.');
		const bad = await post('no at sign');
		expect(bad.status()).toBe(400);
		expect(await bad.text()).toContain('Enter an email address with an @ in it');
	});

	test('TSK-ca957b /signin/new is the same door for someone signed out', async ({ page }) => {
		await page.goto('/signin/new');
		await expect(page).toHaveURL(/\/signin$/);
		await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeVisible();
	});

	test('an email with no account goes on to a new password, and the pencil comes back with it kept', async ({
		page
	}) => {
		const typed = `nobody-${randomBytes(5).toString('hex')}@example.test`;
		await page.goto('/signin');
		await page.waitForLoadState('networkidle');
		await page.getByLabel('Email', { exact: true }).fill(typed);
		await page.getByRole('button', { name: 'Continue', exact: true }).click();
		await expect(page.getByLabel('New password', { exact: true })).toBeVisible();
		await expect(page.getByLabel('Type it again')).toBeVisible();
		await expect(page.getByLabel('Email', { exact: true })).toHaveAttribute('readonly', '');
		await expect(page.getByLabel('Email', { exact: true })).toHaveValue(typed);
		// A new account has no password to type, and no recovery code yet.
		await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toHaveCount(0);
		await expect(page.getByText('Use a recovery code')).toHaveCount(0);

		await page.getByRole('button', { name: 'Change email' }).click();
		const email = page.getByLabel('Email', { exact: true });
		await expect(email).toBeEditable();
		await expect(email).toHaveValue(typed);
		await expect(email).toBeFocused();
		await expect(page.getByLabel('New password', { exact: true })).toHaveCount(0);
	});
});

test.describe('TSK-c34f6f the device remembers the email', () => {
	test('after a sign-in the next visit opens at the password, and the pencil forgets it', async ({
		page,
		context
	}) => {
		await openPasswordStep(page);
		await page.getByLabel('Password', { exact: true }).fill(OWNER_PASSWORD);
		const answer = page.waitForResponse(
			(r) => r.request().method() === 'POST' && new URL(r.url()).search === '?/password'
		);
		await page.getByRole('button', { name: 'Sign in', exact: true }).click();
		const header = (await (await answer).allHeaders())['set-cookie'] ?? '';
		// Only the email, locked down, for a year.
		expect(header).toMatch(new RegExp(`payday-email=${OWNER_EMAIL};`));
		expect(header).toContain('HttpOnly');
		expect(header).toContain('SameSite=Lax');
		expect(header).toContain('Path=/');
		expect(header).toContain('Max-Age=31536000');
		await expect(page.getByTestId('safe-to-spend')).toBeVisible();
		await page.waitForLoadState('networkidle');

		// Sign out keeps it: the next visit is at the password.
		await page.goto('/settings');
		await page.waitForLoadState('networkidle');
		await page.getByRole('main').getByRole('button', { name: 'Sign out', exact: true }).click();
		await expect(page).toHaveURL(/\/signin$/);
		await page.waitForLoadState('networkidle');
		await expect(page.getByLabel('Email', { exact: true })).toHaveValue(OWNER_EMAIL);
		await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
		expect((await context.cookies()).some((c) => REMEMBERED.test(c.name))).toBe(true);

		// The pencil clears the cookie and opens the email step with the same email, focused.
		await page.getByRole('button', { name: 'Change email' }).click();
		const email = page.getByLabel('Email', { exact: true });
		await expect(email).toBeEditable();
		await expect(email).toHaveValue(OWNER_EMAIL);
		await expect(email).toBeFocused();
		await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0);
		expect((await context.cookies()).some((c) => REMEMBERED.test(c.name))).toBe(false);
		// And it stays forgotten.
		await page.goto('/signin');
		await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeVisible();
	});

	test('a made-up cookie shows only the password step, and a bad one is ignored', async ({
		page,
		context,
		baseURL
	}) => {
		const set = (value: string) =>
			context.addCookies([{ name: 'payday-email', value, url: baseURL! }]);
		await set('nobody@example.test');
		await page.goto('/signin');
		await expect(page.getByLabel('Email', { exact: true })).toHaveValue('nobody@example.test');
		await expect(page.getByLabel('Password', { exact: true })).toBeVisible();

		await context.clearCookies();
		await set('not an email');
		await page.goto('/signin');
		await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeVisible();
	});
});

test.describe('TSK-b04b9c TSK-620e05 without JavaScript', () => {
	test.use({ javaScriptEnabled: false });

	test('every step is a plain form post: email, password, signed in, remembered', async ({
		page,
		context
	}) => {
		await page.goto('/signin');
		await page.getByLabel('Email', { exact: true }).fill(OWNER_EMAIL);
		await page.getByRole('button', { name: 'Continue', exact: true }).click();
		const password = page.getByLabel('Password', { exact: true });
		await expect(password).toBeVisible();
		await expect(page.getByLabel('Email', { exact: true })).toHaveValue(OWNER_EMAIL);
		await expect(page.getByLabel('Email', { exact: true })).toHaveAttribute('readonly', '');

		// The pencil works too, and keeps the email in the box.
		await page.getByRole('button', { name: 'Change email' }).click();
		await expect(page.getByLabel('Email', { exact: true })).toBeEditable();
		await expect(page.getByLabel('Email', { exact: true })).toHaveValue(OWNER_EMAIL);
		await page.getByRole('button', { name: 'Continue', exact: true }).click();

		await password.fill(OWNER_PASSWORD);
		await page.getByRole('button', { name: 'Sign in', exact: true }).click();
		await expect(page.getByTestId('safe-to-spend')).toBeVisible();
		expect((await context.cookies()).some((c) => REMEMBERED.test(c.name))).toBe(true);
	});

	test('a wrong password keeps the email and the password step, with a sentence', async ({
		page
	}, info) => {
		// Wrong tries slow every sign-in for a few minutes, so only one project makes them.
		test.skip(info.project.name !== 'laptop', 'wrong tries are counted for every project');
		await page.goto('/signin');
		await page.getByLabel('Email', { exact: true }).fill(OWNER_EMAIL);
		await page.getByRole('button', { name: 'Continue', exact: true }).click();
		await page.getByLabel('Password', { exact: true }).fill('not the password at all');
		await page.getByRole('button', { name: 'Sign in', exact: true }).click();
		await expect(page.getByRole('alert')).toContainText(WRONG);
		await expect(page.getByLabel('Email', { exact: true })).toHaveValue(OWNER_EMAIL);
		await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute(
			'aria-invalid',
			'true'
		);
	});

	test('an email with no account goes on to a new password', async ({ page }) => {
		await page.goto('/signin');
		await page
			.getByLabel('Email', { exact: true })
			.fill(`nobody-${randomBytes(5).toString('hex')}@example.test`);
		await page.getByRole('button', { name: 'Continue', exact: true }).click();
		await expect(page.getByLabel('New password', { exact: true })).toBeVisible();
		await expect(page.getByLabel('Type it again')).toBeVisible();
	});
});

// Kept so the helper is exercised once on its own too: a plain sign-in through both steps.
test('TSK-620e05 signing in through the two steps lands on the home screen', async ({ page }) => {
	await signInWithPassword(page);
	await expect(page.getByTestId('safe-to-spend')).toBeVisible();
});

// TSK-b04b9c: Enter in the password box signs in. The pencil once sat first in the form and took the
// Enter, which sent the person back to the email. It is in a form of its own now.
for (const javaScriptEnabled of [true, false]) {
	test.describe(`TSK-b04b9c Enter signs in (JavaScript ${javaScriptEnabled ? 'on' : 'off'})`, () => {
		test.use({ javaScriptEnabled });

		test('Enter in the password box signs in, and the form starts with its own button', async ({
			page
		}) => {
			await openPasswordStep(page);
			const form = page.locator('form', { has: page.getByLabel('Password', { exact: true }) });
			// The form's own first submit button (what Enter presses) is its main button, not the pencil.
			expect(
				await form.evaluate((f: HTMLFormElement) =>
					[...f.elements]
						.find((e) => (e as HTMLButtonElement).type === 'submit')
						?.textContent?.trim()
				)
			).toBe('Sign in');
			await page.getByLabel('Password', { exact: true }).fill(OWNER_PASSWORD);
			await page.getByLabel('Password', { exact: true }).press('Enter');
			await expect(page.getByTestId('safe-to-spend')).toBeVisible();
		});
	});
}

test('TSK-b04b9c the pencil still returns to the editable email', async ({ page }) => {
	await openPasswordStep(page);
	await page.getByRole('button', { name: 'Change email' }).click();
	const email = page.getByLabel('Email', { exact: true });
	await expect(email).toBeEditable();
	await expect(email).toHaveValue(OWNER_EMAIL);
	await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0);
});
