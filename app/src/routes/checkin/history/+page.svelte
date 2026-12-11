<script lang="ts">
	import '#lib/styles/controls.css';
	import { resolve } from '$app/paths';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>Past payday updates - Payday</title>
</svelte:head>

<main class="page">
	<PageHeader
		title="Past payday updates"
		back={{ href: resolve('/checkin'), label: 'Payday update' }}
	/>

	{#if data.rows.length === 0}
		<p class="muted" data-testid="history-empty">
			No payday updates yet. After your first one, it shows here with what you spent.
		</p>
	{:else}
		<!-- Plain rows: there is no page for a single payday update to open. -->
		<ul class="lines" data-testid="history">
			{#each data.rows as row (row.id)}
				<li data-testid="history-row">
					<span class="main">
						<strong>{row.date}</strong>
						<span class="spent">{row.spending.headline}</span>
						{#if row.saved}<span class="sub" data-testid="history-saved"
								>{row.saved} moved to savings for goals.</span
							>{/if}
						{#if row.logged}<span class="sub" data-testid="history-logged">{row.logged}.</span>{/if}
						<span class="sub">Pay {row.pay}. Expected {row.expected}. It took {row.duration}.</span>
						{#each row.carried as note, i (i)}
							<span class="sub" data-testid="history-carried">{note}.</span>
						{/each}
					</span>
					<span class="money" title="Balance">{row.balance}</span>
				</li>
			{/each}
		</ul>
	{/if}
</main>

<style>
	.main strong,
	.spent {
		display: block;
	}

	.spent {
		font-weight: 600;
	}
</style>
