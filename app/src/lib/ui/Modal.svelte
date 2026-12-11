<script lang="ts">
	import '#lib/styles/controls.css';
	import '#lib/styles/modal.css';
	import { untrack, type Snippet } from 'svelte';

	/*
	 * A form over the page: centred on a laptop, a sheet that slides up from the bottom on a phone.
	 * For short forms only, a few fields that fit one phone screen (Add an expense, Paid early,
	 * Confirm it is you); a form with many fields is a page of its own, like `/schedule/[id]/edit`
	 * (CLAUDE.md, the owner's rule of 2026-12-07). A <dialog>: shown, focus moves into it and stays there, Escape closes it, the page behind
	 * cannot be reached or scrolled, and focus goes back to what opened it.
	 *
	 * The page decides when it is open (`open`) and hears when the person closes it (`onclose`: the
	 * close button, Escape, or a tap beside it). Without JavaScript the page renders it open (asked
	 * for with a link, or after a save it refused) and its close button is a plain link back.
	 *
	 * Its look is in modal.css. A page that loads this only when needed imports that file itself, so
	 * a box the server draws, without a script, is styled too.
	 */
	let {
		id,
		title,
		open,
		closeHref,
		onclose,
		children
	}: {
		/** The dialog's id, for the button that opens it (`aria-controls`). */
		id: string;
		/** Its heading, and its name for screen readers. */
		title: string;
		open: boolean;
		/** The page without the modal: where the close button goes when there is no script. */
		closeHref: string;
		onclose: () => void;
		children: Snippet;
	} = $props();

	let dialog: HTMLDialogElement;

	// The server renders it open with the attribute. After that only show and close change it, so
	// the attribute is written once and never again: Svelte must not re-add it to a closed dialog.
	const openedByServer = untrack(() => open);

	$effect(() => {
		if (open) {
			if (dialog.matches(':modal')) return;
			// Opened by the server, it is shown but not modal: show it again as a modal now.
			if (dialog.open) dialog.close();
			dialog.showModal();
			// A refused save: straight to the first field to correct. Otherwise to the field marked
			// `data-autofocus`, if there is one: the one the box is for.
			(
				dialog.querySelector<HTMLElement>('[aria-invalid="true"]') ??
				dialog.querySelector<HTMLElement>('[data-autofocus]')
			)?.focus();
		} else if (dialog.open) {
			dialog.close();
		}
	});

	$effect(() => {
		// What opened it: the dialog gives focus back to it on closing, but Safari never focuses a
		// tapped link, so there it has nothing to give focus back to.
		let opener: HTMLElement | null = null;
		const remember = (event: Event) => {
			const target = event.target instanceof Element ? event.target : null;
			opener = target?.closest<HTMLElement>(`[aria-controls="${id}"]`) ?? opener;
		};
		// The person closed it. A close made by the effect above, to show it again, is not one:
		// the dialog is open again by the time the event arrives.
		const closed = () => {
			if (dialog.open) return;
			// Safari gives focus back to what had it before the tap (the page, or the part of it
			// around the opener), or leaves it inside the closed dialog: the opener takes it.
			const active = document.activeElement;
			if (
				opener?.isConnected &&
				(!active || dialog.contains(active) || (active !== opener && active.contains(opener)))
			) {
				opener.focus({ preventScroll: true });
			}
			if (open) onclose();
		};
		// A tap on the dimmed page beside it lands on the dialog itself, never inside it.
		const beside = (event: MouseEvent) => {
			if (event.target === dialog) dialog.close();
		};
		document.addEventListener('click', remember, true);
		dialog.addEventListener('close', closed);
		dialog.addEventListener('click', beside);
		return () => {
			document.removeEventListener('click', remember, true);
			dialog.removeEventListener('close', closed);
			dialog.removeEventListener('click', beside);
		};
	});

	function close(event: MouseEvent) {
		event.preventDefault();
		dialog.close();
	}
</script>

<dialog bind:this={dialog} {id} class="modal" aria-labelledby={`${id}-title`} open={openedByServer}>
	<div class="modal-panel">
		<header class="modal-head">
			<h2 id={`${id}-title`}>{title}</h2>
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the caller passes a resolve()d href -->
			<a class="icon-btn" href={closeHref} aria-label="Close" onclick={close}>
				<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
					<path d="M6 6l12 12M18 6L6 18" />
				</svg>
			</a>
		</header>
		<div class="modal-body">
			{@render children()}
		</div>
	</div>
</dialog>
