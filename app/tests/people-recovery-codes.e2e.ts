import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from './support/test.ts';
import { SIGNED_OUT } from './support/auth.ts';
import {
	fillSignUp,
	newAddress,
	newEmail,
	PEOPLE_PASSWORD,
	presentAs,
	signUp
} from './support/people.ts';

/*
 * TSK-019607: the recovery codes can be kept without retyping them. Tapping any code copies the whole
 * set; a link under the main button saves them as a text file. Both say the same words (the unit test of
 * recoveryText.ts has the wording). They run in the people-* projects: people-phone is WebKit, which
 * cannot read the clipboard back, so there only the "Copied" message is checked; people-laptop is
 * Chromium, which reads it back.
 */
test.use({ storageState: SIGNED_OUT });

const DATE_LINE = /^Made on \d{4}-\d{2}-\d{2}$/m;

function expectKeptText(text: string, codes: string[]) {
	expect(text).toContain('Payday recovery codes\r\n');
	expect(text).toMatch(DATE_LINE);
	expect(text).toContain('Site: http');
	expect(text).toContain(
		'Each code works once. Use one if you forget your password. Keep this file private.'
	);
	for (const code of codes) expect(text.split('\r\n')).toContain(code);
	expect(text).not.toContain('@');
}

async function copiesAll(page: Page, browserName: string, codes: string[]) {
	const boxes = page.getByTestId('recovery-code').getByRole('button');
	await expect(page.getByText('Tap any code to copy all of them.')).toBeVisible();
	await expect(boxes).toHaveCount(codes.length);
	// The name of each button is its code, and each is at least 44 pixels tall.
	await expect(boxes.first()).toHaveAccessibleName(codes[0]);
	expect((await boxes.nth(3).boundingBox())!.height).toBeGreaterThanOrEqual(44);

	let copied = '';
	for (const [index, how] of ['click', 'Enter'].entries()) {
		await page.evaluate(() => navigator.clipboard.writeText('').catch(() => {}));
		const box = boxes.nth(index === 0 ? 2 : 5);
		if (how === 'click') await box.click();
		else {
			await box.focus();
			await page.keyboard.press('Enter');
		}
		await expect(page.getByRole('status').filter({ hasText: 'Copied all' })).toHaveText(
			`Copied all ${codes.length} codes.`
		);
		if (browserName === 'chromium') {
			copied = await page.evaluate(() => navigator.clipboard.readText());
			expectKeptText(copied, codes);
		}
	}
	return copied;
}

/** The last step of each test: the copy and the link's place are proved before it. */
async function savesFile(page: Page, browserName: string, codes: string[], copied: string) {
	test.skip(
		browserName === 'webkit' && process.platform === 'linux',
		'WebKit on Linux may never fire the download for text/plain (as in export.e2e.ts); a real iPhone is checked at release'
	);
	const [download] = await Promise.all([
		page.waitForEvent('download'),
		page.getByRole('link', { name: 'Download as a text file' }).click()
	]);
	expect(download.suggestedFilename()).toMatch(/^payday-recovery-codes-\d{4}-\d{2}-\d{2}\.txt$/);
	const text = await readFile((await download.path())!, 'utf8');
	expectKeptText(text, codes);
	if (copied) expect(text).toBe(copied);
}

test.describe('TSK-019607 keeping the recovery codes', () => {
	test('after sign-up: tap a code or press Enter to copy all, and save a file under "I\'ve saved these"', async ({
		page,
		context,
		browserName
	}) => {
		if (browserName === 'chromium')
			await context.grantPermissions(['clipboard-read', 'clipboard-write']);
		const codes = await signUp(page, { email: newEmail(), address: newAddress() });
		expect(codes).toHaveLength(10);
		const copied = await copiesAll(page, browserName, codes);
		// The link is directly under the main button.
		const main = page.getByRole('link', { name: "I've saved these" });
		const link = page.getByRole('link', { name: 'Download as a text file' });
		const [a, b] = [await main.boundingBox(), await link.boundingBox()];
		expect(b!.y).toBeGreaterThan(a!.y + a!.height - 1);
		await savesFile(page, browserName, codes, copied);
	});

	test('in Settings, new codes copy and save the same way', async ({
		page,
		context,
		browserName
	}) => {
		if (browserName === 'chromium')
			await context.grantPermissions(['clipboard-read', 'clipboard-write']);
		await signUp(page, { email: newEmail(), address: newAddress() });
		await page.getByRole('link', { name: "I've saved these" }).click();
		await page.getByRole('button', { name: 'Not now' }).click();
		await page.goto('/settings/security');
		// A sign-up just now counts as confirmed; if the page asks anyway, confirm.
		const ask = page.getByRole('button', { name: 'Confirm it is you' });
		const make = page.getByRole('button', { name: 'Make new recovery codes' });
		await expect(ask.or(make)).toBeVisible();
		if (await ask.isVisible()) {
			await page.waitForLoadState('networkidle');
			await ask.click();
			const box = page.getByRole('dialog', { name: 'Confirm it is you' });
			await box.getByLabel('Password', { exact: true }).fill(PEOPLE_PASSWORD);
			await box.getByRole('button', { name: 'Confirm with your password' }).click();
			await expect(box).toBeHidden();
		}
		await page.getByRole('button', { name: 'Make new recovery codes' }).click();
		await expect(page.getByText('Your new codes.')).toBeVisible();
		const codes = (await page.getByTestId('recovery-code').allTextContents()).map((c) => c.trim());
		expect(codes).toHaveLength(10);
		const copied = await copiesAll(page, browserName, codes);
		// There is no continue button here: the link sits directly under the codes.
		const list = await page.getByRole('list', { name: 'Recovery codes' }).boundingBox();
		const link = page.getByRole('link', { name: 'Download as a text file' });
		expect((await link.boundingBox())!.y).toBeGreaterThan(list!.y + list!.height);
		await savesFile(page, browserName, codes, copied);
	});

	test.describe('without JavaScript', () => {
		test.use({ javaScriptEnabled: false });

		test('the codes are plain text: no buttons, no hint, no download link', async ({ page }) => {
			await presentAs(page, newAddress());
			await page.goto('/signin');
			await fillSignUp(page, { email: newEmail() });
			await page.getByRole('button', { name: 'Create a free account' }).click();
			await expect(page.getByTestId('recovery-code')).toHaveCount(10);
			await expect(page.getByTestId('recovery-code').getByRole('button')).toHaveCount(0);
			await expect(page.getByText('Tap any code to copy all of them.')).toHaveCount(0);
			await expect(page.getByRole('link', { name: 'Download as a text file' })).toHaveCount(0);
			await expect(page.getByRole('status')).toHaveCount(0);
			expect((await page.getByTestId('recovery-code').first().textContent())!.trim()).toMatch(
				/^[A-Z0-9-]{8,}$/i
			);
		});
	});
});
