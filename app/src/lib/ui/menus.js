// The ⋮ menus (#lib/ui/KebabMenu.svelte) and the phone's More tab (#lib/nav/AppNav.svelte) close the
// way menus do: Escape (focus back on the button), a tap anywhere else, and choosing an item. A plain
// script, loaded on every page from the layout's <head> like the glow, because pages such as Loans
// send no other JavaScript. Without it a menu is still a working <details>: its button opens and
// closes it.
(() => {
	const MENU = 'details:is(.kebab, .nav-more)';
	/** @param {HTMLDetailsElement} menu */
	const close = (menu) => {
		menu.open = false;
	};

	document.addEventListener('keydown', (event) => {
		if (event.key !== 'Escape') return;
		const menu =
			event.target instanceof Element
				? event.target.closest(/** @type {'details'} */ (`${MENU}[open]`))
				: null;
		if (!menu) return;
		event.preventDefault();
		close(menu);
		menu.querySelector('summary')?.focus();
	});

	// Anywhere outside an open menu closes it; one opened by this tap is the one it lands in.
	document.addEventListener('pointerdown', (event) => {
		for (const menu of document.querySelectorAll(/** @type {'details'} */ (`${MENU}[open]`))) {
			if (!(event.target instanceof Node) || !menu.contains(event.target)) close(menu);
		}
	});

	// An item was chosen: a download starts and the page stays, so the menu should not.
	document.addEventListener('click', (event) => {
		// The More sheet stays on screen while the app changes page under it: it closes too.
		const item =
			event.target instanceof Element
				? event.target.closest('.kebab-items a, .nav-more .sheet a')
				: null;
		const menu = item?.closest(/** @type {'details'} */ (MENU));
		if (menu) close(menu);
	});
})();
