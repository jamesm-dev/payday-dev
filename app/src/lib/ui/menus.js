// The ⋮ menus (#lib/ui/KebabMenu.svelte) and the phone's "More" drawer (#lib/nav/AppNav.svelte)
// close the way menus do: Escape (focus back on the button), a tap anywhere else, and choosing an
// item. A plain script, loaded on every page from the layout's <head> like the glow, because pages
// such as Loans send no other JavaScript. Without it a menu is still a working <details>: its
// button opens and closes it.
(() => {
	const MENU = ':is(details.kebab, details.more)';
	/** @param {HTMLDetailsElement} menu */
	const close = (menu) => {
		menu.open = false;
	};

	document.addEventListener('keydown', (event) => {
		if (event.key !== 'Escape') return;
		// The menu holding the focus; or the open drawer, which Safari does not focus on a tap.
		const menu =
			(event.target instanceof Element
				? event.target.closest(/** @type {'details'} */ (`${MENU}[open]`))
				: null) ?? document.querySelector(/** @type {'details'} */ ('details.more[open]'));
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

	// An item was chosen: a download starts and the page stays, so the menu should not; or a drawer
	// row, and the page under it changes. A tap on the drawer's dimmed backdrop, which sits inside it,
	// closes it too: on the click, not the press, so the tap never lands on a link under it.
	document.addEventListener('click', (event) => {
		const item =
			event.target instanceof Element
				? event.target.closest('.kebab-items a, .drawer a, .more .scrim')
				: null;
		const menu = item?.closest(/** @type {'details'} */ (MENU));
		if (menu) close(menu);
	});
})();
