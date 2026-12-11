import { expect, type Page } from './test.ts';

/**
 * Opens the "Add an expense" box on Home or the offline page, as a person does, and gives it back.
 * Without a script the button opens the page again with the box drawn open.
 */
export async function openExpenseBox(page: Page) {
	await page.getByRole('button', { name: 'Add an expense', exact: true }).click();
	const box = page.getByRole('dialog', { name: 'Add an expense' });
	await expect(box).toBeVisible();
	return box;
}

/**
 * Opens the "Update my balance" box on Home, as a person does: the pencil beside the number, or
 * "Add your balance" before there is one. Use it once the page has hydrated.
 */
export async function openBalanceBox(page: Page) {
	await page
		.getByRole('button', { name: /^(Update my balance|Add your balance)$/ })
		.first()
		.click();
	const box = page.getByRole('dialog', { name: 'Update my balance' });
	await expect(box).toBeVisible();
	return box;
}
