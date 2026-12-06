<script lang="ts">
	import '#lib/styles/controls.css';
	import type { Snippet } from 'svelte';
	import BackLink from '#lib/ui/BackLink.svelte';

	/**
	 * The top of a page: a way back, the title, a plain sentence under it, and one action. `tool` is
	 * a small icon button (edit) on the right of the title and its sentence, at every width.
	 *
	 * The way back (BackLink) goes to the page the person came from, and is named after it. `back` is
	 * where it goes when that is not known: the page above this one. A page without `back` is a
	 * section of its own (Plan, Bills, Loans), reached from the navigation.
	 */
	let {
		title,
		back,
		description,
		action,
		tool
	}: {
		title: string;
		back?: { href: string; label: string };
		description?: string;
		action?: Snippet;
		tool?: Snippet;
	} = $props();
</script>

<header class="page-header">
	{#if back}<BackLink {title} {back} />{/if}
	<div class="top">
		<div class="text">
			<div class="title-row">
				<h1>{title}</h1>
				{#if action}<div class="action">{@render action()}</div>{/if}
			</div>
			{#if description}<p class="description">{description}</p>{/if}
		</div>
		{#if tool}<div class="tool">{@render tool()}</div>{/if}
	</div>
</header>

<style>
	.page-header {
		margin-bottom: var(--space-6);
	}

	.top {
		display: flex;
		align-items: center;
		gap: var(--space-4);
	}

	.text {
		flex: 1 1 auto;
		min-width: 0;
	}

	.tool {
		flex: none;
	}

	.title-row {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
	}

	/* The page's own h1 rules live in controls.css; this keeps the header correct without them. */
	.title-row h1 {
		margin: 0;
		font-size: var(--text-2xl);
		font-weight: 600;
		line-height: var(--leading-tight);
		overflow-wrap: break-word;
	}

	.description {
		margin: var(--space-2) 0 0;
		color: var(--color-text-muted);
		font-size: var(--text-base);
	}

	@media (min-width: 48rem) {
		.title-row {
			flex-direction: row;
			align-items: center;
			justify-content: space-between;
			gap: var(--space-4);
		}
	}
</style>
