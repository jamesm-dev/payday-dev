import type { PageLoad } from './$types';

/**
 * One address, two pages: the product page for a visitor, the number for the owner. The product
 * page is imported only when it is the one shown, on the server and in the browser, so its code
 * and its motion never reach the signed-in home screen's bundle (its 60 KB budget, SPECS).
 */
export const load: PageLoad = async ({ data, url }) => {
	if (!data.landing) {
		// The "Paid early" box, likewise, only when the page opens with it: asked for without a script
		// (`?pay=`), or after a refused payment (`?/paid`). With a script, Paid early fetches it.
		const boxed = url.searchParams.has('pay') || url.searchParams.has('/paid');
		const PayBox = boxed ? (await import('#lib/ui/PayEarlyBox.svelte')).default : null;
		// The "Add an expense" box too: asked for without a script (`?add`), or after a refused
		// expense (`?/expense`). With a script, Add an expense fetches it.
		const adding = url.searchParams.has('add') || url.searchParams.has('/expense');
		const AddBox = adding ? (await import('#lib/home/AddExpenseBox.svelte')).default : null;
		// And "Update my balance": `?balance`, or a refused balance (`?/balance`).
		const balancing = url.searchParams.has('balance') || url.searchParams.has('/balance');
		const BalanceBox = balancing ? (await import('#lib/home/BalanceBox.svelte')).default : null;
		return { ...data, Landing: null, PayBox, AddBox, BalanceBox };
	}
	const { default: Landing } = await import('#lib/landing/Landing.svelte');
	return { ...data, Landing, PayBox: null, AddBox: null, BalanceBox: null };
};
