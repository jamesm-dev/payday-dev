<script lang="ts">
	import { onMount } from 'svelte';
	import { publicUrl } from '#lib/site.ts';
	import { recoveryCodesText, recoveryFileName } from './recoveryText.ts';

	let { codes }: { codes: string[] } = $props();

	// Needs JavaScript to build the file, so it is drawn only once the page has started.
	let ready = $state(false);
	onMount(() => (ready = true));

	/*
	 * A file made here, from a blob: it has no server headers to lose, so the download attribute is fine
	 * (stack.md's "no download attribute" rule is about links to server routes). The blob: address is the
	 * page's own origin, so the CSP's default-src 'self' allows it.
	 */
	function download(event: Event) {
		event.preventDefault();
		const url = URL.createObjectURL(
			new Blob([recoveryCodesText(codes, new Date(), publicUrl('/'))], {
				type: 'text/plain;charset=utf-8'
			})
		);
		const link = document.createElement('a');
		link.href = url;
		link.download = recoveryFileName(new Date());
		document.body.append(link);
		link.click();
		link.remove();
		// Some browsers (older iOS Safari among them) still read the blob after the click; a minute is
		// safe, and the file holds nothing the page does not already show.
		setTimeout(() => URL.revokeObjectURL(url), 60_000);
	}
</script>

{#if ready}
	<!-- A link that makes a file, not a place to go. -->
	<a class="save" href="#download" onclick={download}>Download as a text file</a>
{/if}

<style>
	.save {
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: var(--control-height-sm);
		color: var(--color-text-muted);
		text-align: center;
		text-decoration: underline;
	}

	.save:hover {
		color: var(--color-text);
	}

	.save:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
	}
</style>
