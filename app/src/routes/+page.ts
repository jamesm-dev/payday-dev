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
		return { ...data, Landing: null, PayBox };
	}
	const { default: Landing } = await import('#lib/landing/Landing.svelte');
	return { ...data, Landing, PayBox: null };
};
