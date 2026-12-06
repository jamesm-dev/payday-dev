import { expect, test } from './support/test.ts';
import { SIGNED_OUT } from './support/auth.ts';
import { newAddress, newEmail, PEOPLE_PASSWORD, presentAs } from './support/people.ts';

/*
 * Phase 13, email first (ADR-0030): what makes an account, or counts email checks, from an address
 * of its own. One sign-up per project: a sign-up costs one of the site's 30 an hour.
 */
test.use({ storageState: SIGNED_OUT });

test.describe('TSK-87ef96 TSK-b04b9c TSK-620e05 a new person without JavaScript', () => {
	test.use({ javaScriptEnabled: false });

	test('email, new password, recovery codes: plain form posts, and the email is remembered', async ({
		page,
		context
	}) => {
		const email = newEmail();
		await presentAs(page, newAddress());
		await page.goto('/signin');
		await page.getByLabel('Email', { exact: true }).fill(email);
		await page.getByRole('button', { name: 'Continue', exact: true }).click();

		await expect(page.getByLabel('Email', { exact: true })).toHaveValue(email);
		await page.getByLabel('New password', { exact: true }).fill(PEOPLE_PASSWORD);
		await page.getByLabel('Type it again').fill(`${PEOPLE_PASSWORD} oops`);
		await page.getByRole('button', { name: 'Create a free account' }).click();
		// A mistake keeps the email and the step, and says why.
		await expect(page.getByRole('alert')).toContainText('The two passwords are not the same.');
		await expect(page.getByLabel('Email', { exact: true })).toHaveValue(email);

		await page.getByLabel('New password', { exact: true }).fill(PEOPLE_PASSWORD);
		await page.getByLabel('Type it again').fill(PEOPLE_PASSWORD);
		await page.getByRole('button', { name: 'Create a free account' }).click();
		await expect(page.getByRole('heading', { name: 'Save your recovery codes' })).toBeVisible();
		await expect(page.getByTestId('recovery-code')).toHaveCount(10);
		const cookies = await context.cookies();
		expect(cookies.some((c) => c.name === 'session')).toBe(true);
		expect(cookies.find((c) => c.name === 'payday-email')?.value).toBe(email);

		// "I've saved these" is a real link, so without JavaScript it goes on to guided setup (TSK-87ef96).
		await page.getByRole('link', { name: "I've saved these" }).click();
		await expect(page).toHaveURL(/\/setup$/);
		await expect(page.getByRole('heading', { name: "Let's set up Payday" })).toBeVisible();
	});
});

test.describe('TSK-e90cc7 the email-check limit', () => {
	test('the eleventh check from one address waits about three seconds, and other addresses do not', async ({
		request,
		baseURL
	}) => {
		const origin = new URL(baseURL!).origin;
		const address = newAddress();
		const check = async (from: string) => {
			const started = Date.now();
			const response = await request.post('/signin?/email', {
				form: { email: newEmail() },
				headers: { origin, 'x-forwarded-proto': 'http', 'x-forwarded-for': from }
			});
			expect(response.status()).toBe(200);
			return Date.now() - started;
		};
		for (let i = 0; i < 10; i++) expect(await check(address), `check ${i + 1}`).toBeLessThan(2500);
		expect(await check(address), 'check 11').toBeGreaterThanOrEqual(2900);
		expect(await check(newAddress()), 'another address').toBeLessThan(2500);
	});
});

// TSK-b04b9c: Enter in "Type it again" creates the account. The pencil once took that Enter.
for (const javaScriptEnabled of [true, false]) {
	test.describe(`TSK-b04b9c Enter creates the account (JavaScript ${javaScriptEnabled ? 'on' : 'off'})`, () => {
		test.use({ javaScriptEnabled });

		test('Enter in "Type it again" shows the recovery codes', async ({ page }) => {
			await presentAs(page, newAddress());
			await page.goto('/signin');
			await page.waitForLoadState('networkidle');
			await page.getByLabel('Email', { exact: true }).fill(newEmail());
			await page.getByRole('button', { name: 'Continue', exact: true }).click();
			const form = page.locator('form', { has: page.getByLabel('Type it again') });
			// The form's own first submit button (what Enter presses) is its main button, not the pencil.
			expect(
				await form.evaluate((f: HTMLFormElement) =>
					[...f.elements]
						.find((e) => (e as HTMLButtonElement).type === 'submit')
						?.textContent?.trim()
				)
			).toBe('Create a free account');
			await page.getByLabel('New password', { exact: true }).fill(PEOPLE_PASSWORD);
			await page.getByLabel('Type it again').fill(PEOPLE_PASSWORD);
			await page.getByLabel('Type it again').press('Enter');
			await expect(page.getByRole('heading', { name: 'Save your recovery codes' })).toBeVisible();
			await expect(page.getByTestId('recovery-code')).toHaveCount(10);
		});
	});
}
