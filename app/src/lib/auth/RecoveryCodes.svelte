<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { publicUrl } from '#lib/site.ts';
	import { recoveryCodesText } from './recoveryText.ts';

	let { codes }: { codes: string[] } = $props();

	// With JavaScript each code is a button that copies the whole set (TSK-019607). Without it the codes
	// stay plain selectable text: no buttons and no hint, since they would do nothing.
	let ready = $state(false);
	let status = $state('');
	let copied = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;
	onMount(() => {
		ready = true;
		return () => clearTimeout(timer);
	});

	async function copyAll() {
		// Emptied first, so a second copy is a change the live region announces again.
		status = '';
		await tick();
		try {
			await navigator.clipboard.writeText(recoveryCodesText(codes, new Date(), publicUrl('/')));
			status = `Copied all ${codes.length} codes.`;
			copied = true;
			clearTimeout(timer);
			timer = setTimeout(() => (copied = false), 2000);
		} catch {
			copied = false;
			// Text inside a button is hard to select by hand, so point to the file instead.
			status = 'Could not copy. Use "Download as a text file" below instead.';
		}
	}
</script>

{#if ready}
	<p id="codes-hint" class="hint muted">Tap any code to copy all of them.</p>
{/if}
<ol class="codes" aria-label="Recovery codes">
	{#each codes as code (code)}
		<li data-testid="recovery-code" class:copied>
			{#if ready}
				<button type="button" aria-describedby="codes-hint" onclick={copyAll}>
					<code>{code}</code>
				</button>
			{:else}
				<code>{code}</code>
			{/if}
		</li>
	{/each}
</ol>
{#if ready}
	<p class="status muted" role="status">{status}</p>
{/if}

<style>
	.hint {
		margin: var(--space-4) 0 0;
		font-size: var(--text-sm);
	}

	.codes {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
		gap: var(--space-2);
		margin: var(--space-4) 0;
		padding: 0;
		list-style: none;
	}

	.hint + .codes {
		margin-top: var(--space-2);
	}

	li {
		border: 1px solid var(--color-border);
		border-radius: var(--radius-2);
		background: var(--color-surface-2);
	}

	li:not(:has(button)) {
		padding: var(--space-2) var(--space-3);
	}

	li.copied {
		border-color: var(--color-accent);
	}

	button {
		display: block;
		width: 100%;
		min-height: var(--control-height-sm);
		padding: var(--space-2) var(--space-3);
		border: 0;
		border-radius: inherit;
		background: transparent;
		color: inherit;
		font: inherit;
		text-align: start;
		cursor: pointer;
	}

	button:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
	}

	code {
		font-family: var(--font-mono);
		font-size: var(--text-base);
		letter-spacing: 0.04em;
		white-space: nowrap;
	}

	.status {
		min-height: 1.5em;
		margin: 0 0 var(--space-4);
		font-size: var(--text-sm);
	}
</style>
