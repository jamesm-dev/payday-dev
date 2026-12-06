<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	import { cameFrom, type CameFrom } from '#lib/nav/cameFrom.ts';

	/**
	 * The way back, above a page's title: a chevron and the name of the page the person came from,
	 * and the browser's own Back when that page is the one before this in the history. `back` is
	 * where it goes when that is not known (opened from a bookmark or a new tab, or without
	 * JavaScript): the page above this one. `title` is this page's own name, remembered so a page
	 * opened from here can name it.
	 */
	let { title, back }: { title: string; back: { href: string; label: string } } = $props();

	let previous = $state<CameFrom | null>(null);
	afterNavigate((navigation) => {
		previous = cameFrom(navigation, title);
	});

	const target = $derived(previous ?? { ...back, history: false });

	function goBack(event: MouseEvent) {
		if (!previous?.history) return;
		// A new tab or window asked for: let the link do it.
		if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
			return;
		}
		event.preventDefault();
		history.back();
	}
</script>

<!-- eslint-disable svelte/no-navigation-without-resolve -- resolve()d by the caller, or a path this app just showed -->
<a
	class="back-link"
	href={target.href}
	aria-label={target.label ? `Back to ${target.label}` : 'Back'}
	onclick={goBack}>{target.label || 'Back'}</a
>

<!-- eslint-enable svelte/no-navigation-without-resolve -->

<style>
	.back-link {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		min-height: var(--control-height-sm);
		margin-bottom: var(--space-1);
		color: var(--color-text-muted);
		font-size: var(--text-sm);
		text-decoration: none;
	}

	.back-link::before {
		content: '';
		box-sizing: border-box;
		width: var(--space-2);
		height: var(--space-2);
		border-bottom: 2px solid currentColor;
		border-left: 2px solid currentColor;
		transform: rotate(45deg);
	}

	.back-link:hover {
		color: var(--color-text);
	}
</style>
