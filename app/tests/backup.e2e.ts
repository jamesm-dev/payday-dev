import { expect, test, type Page } from './support/test.ts';
import { OWNER_PASSWORD, SIGNED_OUT, signInWithPassword } from './support/auth.ts';

/*
 * The backup file: downloaded behind the 5-minute confirmation, refused when it is not a Payday
 * backup, and restored (the budget replaced, the number back exactly). It changes the shared
 * household for a moment, so it runs in its own project after the read-only ones and ends by
 * restoring the file it downloaded: the household is as it was found. The file is fetched with the
 * page's own session, not a download event: WebKit on Linux does not fire one for every type.
 */

const HEADERS = { 'x-forwarded-proto': 'http', 'x-forwarded-for': '203.0.113.64' };

/*
 * Each test starts from a session of its own, signed in with a password a moment ago, which counts
 * as the confirmation for 5 minutes. The shared session from the setup project is as old as the run
 * by the time this project starts; once the suite grew to reach it about 5 minutes in, that
 * confirmation ran out partway through the round trip (failing on main by 2026-12-06).
 */
test.use({ storageState: SIGNED_OUT });
test.beforeEach(async ({ page }) => {
	await signInWithPassword(page);
});
const word = (page: Page) => page.getByLabel('Type DELETE to confirm');
const file = (page: Page) => page.getByLabel(/^Backup file/);
const replace = (page: Page) =>
	page.getByRole('button', { name: 'Replace my budget with this backup' });

async function confirmOwner(page: Page) {
	await page.goto('/settings/security');
	await page.waitForLoadState('networkidle'); // the form is safe to use once the page has hydrated
	// Still confirmed from a moment ago (the page then offers no button): nothing to do. Asking
	// every time means no step runs at the edge of the 5 minutes.
	const ask = page.getByRole('button', { name: 'Confirm it is you' });
	if (await ask.count()) {
		await ask.click();
		const box = page.getByRole('dialog', { name: 'Confirm it is you' });
		await box.getByLabel('Password', { exact: true }).fill(OWNER_PASSWORD);
		await box.getByRole('button', { name: 'Confirm with your password' }).click();
	}
	// "This lasts 5 minutes." right after confirming, or the time actually left (Phase 12).
	await expect(page.getByText(/^Confirmed\. This lasts /)).toBeVisible();
	// The confirmation is a plain form post: let its page finish loading, or WebKit reports the next
	// page.goto as "Frame load interrupted".
	await page.waitForLoadState('networkidle');
}

async function number(page: Page) {
	await page.goto('/');
	return (await page.getByTestId('safe-to-spend').textContent())!.trim();
}

async function upload(page: Page, text: string, typed = 'DELETE') {
	await confirmOwner(page);
	await page.goto('/settings/backup');
	await file(page).setInputFiles({
		name: 'backup.json',
		mimeType: 'application/json',
		buffer: Buffer.from(text)
	});
	await word(page).fill(typed);
	await replace(page).click();
}

test.describe('TSK-F3FBD8 TSK-818581 TSK-2FB11D TSK-B78EFD download a full backup, refuse a bad file, restore a good one', () => {
	test('the round trip, behind the confirmation', async ({ page, browser, baseURL }) => {
		const before = await number(page);

		// Never downloaded: Settings says so, and suggests one.
		await page.goto('/settings');
		await expect(page.getByTestId('backup-sub')).toContainText('not downloaded a backup yet');
		await page.goto('/settings/backup');
		await expect(page.getByTestId('last-backup')).toContainText('not downloaded a backup yet');
		await expect(page.getByTestId('backup-due')).toBeVisible();
		await expect(page.getByText('It holds your whole budget in plain text')).toBeVisible();

		// Signed out, the route is not there to be fetched. (An unconfirmed session cannot be tested
		// here: every session in this run signed in with a password minutes ago, which counts as a
		// confirmation, and five minutes cannot be waited out.)
		const signedOut = await browser.newContext({
			serviceWorkers: 'block',
			baseURL,
			storageState: SIGNED_OUT,
			extraHTTPHeaders: HEADERS
		});
		const away = await signedOut.request.get('/settings/backup/download', {
			headers: { accept: 'text/html' },
			maxRedirects: 0
		});
		expect([away.status(), away.headers().location ?? (await away.text()).slice(0, 80)]).toEqual([
			303,
			'/signin?next=%2Fsettings%2Fbackup%2Fdownload'
		]);
		const api = await signedOut.request.get('/settings/backup/download', { maxRedirects: 0 });
		expect(api.status()).toBe(401);
		await signedOut.close();

		await confirmOwner(page);
		await page.goto('/settings/backup');
		const href = await page
			.getByRole('link', { name: 'Download a full backup' })
			.getAttribute('href');
		// The link may be relative to the page (SvelteKit's resolve), so resolve it as the browser would.
		const target = new URL(href!, page.url()).pathname;
		expect(target).toBe('/settings/backup/download');
		const response = await page.request.get(new URL(href!, page.url()).href);
		expect(response.status()).toBe(200);
		expect(response.headers()['content-disposition']).toMatch(
			/^attachment; filename="payday-backup-\d{4}-\d{2}-\d{2}\.json"$/
		);
		expect(response.headers()['cache-control']).toBe('private, no-store');
		const text = await response.text();
		const doc = JSON.parse(text);
		// Version 4 since Phase 14 (TSK-89ee29): it also keeps parts paid early and carried amounts.
		expect(doc).toMatchObject({ format: 'payday-backup', version: 4 });
		expect(doc.scheduleItems.length).toBeGreaterThan(0);
		expect(text).not.toMatch(/password|passkey|recovery|session|endpoint/i);

		// Now it says when, and stops nagging.
		await page.goto('/settings/backup');
		await expect(page.getByTestId('last-backup')).toContainText('Last downloaded on');
		await expect(page.getByTestId('backup-due')).toHaveCount(0);
		await page.goto('/settings');
		await expect(page.getByTestId('backup-sub')).not.toContainText('Download one now');

		// A file that is not a backup, or is from a newer version, changes nothing, in words.
		await upload(page, 'this is not a backup');
		await expect(page.getByRole('alert')).toContainText('not a Payday backup');
		await expect(page.getByRole('alert')).toContainText('nothing was changed');
		await upload(page, JSON.stringify({ ...doc, version: 5 }));
		await expect(page.getByRole('alert')).toContainText('newer version');
		const broken = {
			...doc,
			loans: doc.loans.map((l: object) => ({ ...l, scheduleItemId: 9999 }))
		};
		await upload(page, JSON.stringify(broken));
		await expect(page.getByRole('alert')).toContainText('does not add up');
		// The word is asked for too.
		await upload(page, text, 'nope');
		await expect(page.getByRole('alert')).toContainText('Type DELETE');
		expect(await number(page)).toBe(before);

		// A file made by another account is refused until the box is ticked; ticked, it restores.
		const foreign = { ...doc, backupId: 'another-account-id' };
		await upload(page, JSON.stringify(foreign));
		await expect(page.getByRole('alert')).toContainText('different Payday account');
		await expect(page.getByRole('alert')).toContainText('Nothing was changed');
		expect(await number(page)).toBe(before);
		await page.goto('/settings/backup');
		await file(page).setInputFiles({
			name: 'backup.json',
			mimeType: 'application/json',
			buffer: Buffer.from(JSON.stringify(foreign))
		});
		await word(page).fill('DELETE');
		await page.getByLabel('Yes, this is my budget from another account').check();
		await replace(page).click();
		await expect(page).toHaveURL(/\/$/);
		await expect(page.getByText('Your backup is restored.')).toBeVisible();
		expect(await number(page)).toBe(before);

		// A different budget (a bigger balance) replaces this one; the original brings the number back exactly.
		const richer = structuredClone(doc);
		richer.accounts[0].balanceMinor += 123400;
		await upload(page, JSON.stringify(richer));
		await expect(page).toHaveURL(/\/$/);
		await expect(page.getByText('Your backup is restored.')).toBeVisible();
		expect(await number(page)).not.toBe(before);

		await upload(page, text);
		await expect(page).toHaveURL(/\/$/);
		await expect(page.getByText('Your backup is restored.')).toBeVisible();
		expect(await number(page)).toBe(before);
	});

	test('TSK-F3FBD8 the back link, and a drop zone that shows the chosen file', async ({ page }) => {
		await page.goto('/settings/backup');
		await page.getByRole('link', { name: 'Back to Settings' }).click();
		await expect(page).toHaveURL(/\/settings$/);
		await page.goto('/settings/backup');
		await page.waitForLoadState('networkidle'); // the name is shown by the page's script
		await expect(page.getByText('Drop your backup file here')).toBeVisible();
		await expect(page.getByText('or choose a file')).toBeVisible();
		await expect(page.getByTestId('file-drop-name')).toHaveText('');
		await expect(file(page)).toHaveAttribute('accept', '.json,application/json');
		await expect(file(page)).toHaveAttribute('name', 'file');
		await file(page).setInputFiles({
			name: 'my-budget.json',
			mimeType: 'application/json',
			buffer: Buffer.from('{}')
		});
		await expect(page.getByTestId('file-drop-name')).toHaveText('my-budget.json');
		// The whole zone is the input: a tap anywhere on it is a tap on the picker, and it is a big target.
		const input = await file(page).boundingBox();
		expect(input!.height).toBeGreaterThanOrEqual(44);
		expect(input!.width).toBeGreaterThan(200);
	});

	test('TSK-F3FBD8 the drop zone works with JavaScript off', async ({ page, browser, baseURL }) => {
		const quiet = await browser.newContext({
			javaScriptEnabled: false,
			serviceWorkers: 'block',
			baseURL,
			storageState: await page.context().storageState(),
			extraHTTPHeaders: HEADERS
		});
		const plain = await quiet.newPage();
		await plain.goto('/settings/backup');
		await expect(plain.getByRole('link', { name: 'Back to Settings' })).toBeVisible();
		await expect(plain.getByText('Drop your backup file here')).toBeVisible();
		await file(plain).setInputFiles({
			name: 'backup.json',
			mimeType: 'application/json',
			buffer: Buffer.from('this is not a backup')
		});
		await word(plain).fill('DELETE');
		await replace(plain).click();
		await expect(plain.getByRole('alert')).toContainText('not a Payday backup');
		await quiet.close();
	});
});
