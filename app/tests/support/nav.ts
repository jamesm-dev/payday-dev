import type { Page } from './test.ts';

/** The main navigation: a sidebar on a laptop, a tab bar along the bottom on a phone. */
export const mainNav = (page: Page) => page.getByRole('navigation', { name: 'Main' });

/** "More" in the phone's tab bar, which opens the drawer with Plan and Update. */
export const moreTab = (page: Page) => mainNav(page).locator('summary');

/**
 * A section's link in the main navigation, as a person reaches it: in the sidebar on a laptop; on a
 * phone, in the tab bar, or for Plan and Update in the drawer that More opens.
 */
export async function navLink(page: Page, name: string) {
	const link = mainNav(page).getByRole('link', { name, exact: true });
	if (!(await link.isVisible())) await moreTab(page).click();
	return link;
}
