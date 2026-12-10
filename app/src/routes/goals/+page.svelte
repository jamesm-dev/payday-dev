<script lang="ts">
	import '#lib/styles/controls.css';
	import { resolve } from '$app/paths';
	import ProgressRing from '#lib/goals/ProgressRing.svelte';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>Goals - Payday</title>
</svelte:head>

<main class="page">
	<PageHeader
		title="Goals"
		description="Things you are saving for. Money you put into a goal comes off your safe-to-spend number, so you do not spend it by mistake."
	>
		{#snippet action()}
			<a class="btn small secondary" href={resolve('/goals/new')}>Add a goal</a>
		{/snippet}
	</PageHeader>

	{#if data.goals.length === 0}
		<p class="muted" data-testid="goals-empty">
			No goals yet. Add one, like a new phone or a trip, and Payday shows how close you are.
		</p>
	{:else}
		<ul class="goals" data-testid="goal-list">
			{#each data.goals as goal (goal.id)}
				<li class="card" data-testid="goal" data-name={goal.name}>
					<a
						class="goal-link"
						href={resolve('/goals/[id]', { id: goal.id })}
						aria-labelledby={`goal-name-${goal.id}`}
					>
						<ProgressRing percent={goal.percent} />
						<span class="body">
							<span class="name" id={`goal-name-${goal.id}`}>{goal.name}</span>
							<span class="saved" data-testid="goal-saved">{goal.saved} saved of {goal.target}</span
							>
							{#if goal.reached}
								<span class="note" data-testid="goal-state">Reached</span>
							{:else}
								<span class="note" data-testid="goal-left">{goal.left} left</span>
								{#if goal.perPayday}
									<span class="note" data-testid="goal-per-payday">{goal.perPayday}</span>
								{/if}
							{/if}
						</span>
					</a>
				</li>
			{/each}
		</ul>
	{/if}
</main>

<style>
	.goals {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.goals .card {
		padding: 0;
		overflow: hidden;
	}

	.goal-link {
		display: flex;
		gap: var(--space-4);
		align-items: center;
		box-sizing: border-box;
		min-height: 3.5rem;
		padding: var(--space-6);
		color: var(--color-text);
		text-decoration: none;
	}

	.goal-link:hover,
	.goal-link:active {
		background: var(--color-surface-2);
	}

	.goal-link:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: -2px;
	}

	.goal-link::after {
		content: '';
		flex: none;
		box-sizing: border-box;
		width: var(--space-2);
		height: var(--space-2);
		border-top: 2px solid var(--color-text-muted);
		border-right: 2px solid var(--color-text-muted);
		transform: rotate(45deg);
	}

	.body {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: var(--space-1);
		min-width: 0;
	}

	.name {
		font-size: var(--text-lg);
		font-weight: 600;
		overflow-wrap: anywhere;
	}

	.saved {
		font-variant-numeric: tabular-nums;
	}

	.note {
		font-size: var(--text-sm);
		color: var(--color-text-muted);
	}
</style>
