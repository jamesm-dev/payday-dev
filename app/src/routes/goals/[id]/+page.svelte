<script lang="ts">
	import '#lib/styles/controls.css';
	import { resolve } from '$app/paths';
	import ProgressRing from '#lib/goals/ProgressRing.svelte';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import DateField from '#lib/ui/DateField.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const goal = $derived(data.goal);
	const deposit = $derived(form?.deposit);
	const withdraw = $derived(form?.withdraw);
	const entryProblem = $derived(form?.entry);
	const update = $derived(form?.update);
	const values = $derived(update?.values ?? data.edit);
	const problems = $derived<Record<string, string | undefined>>(update?.problems ?? {});
</script>

<svelte:head>
	<title>{goal.name} - Payday</title>
</svelte:head>

<main class="page">
	<PageHeader title={goal.name} back={{ href: resolve('/goals'), label: 'Goals' }} />

	<section class="summary" aria-label="Progress">
		<ProgressRing percent={goal.percent} size="large" />
		<dl class="facts">
			<div>
				<dt>Saved</dt>
				<dd data-testid="goal-saved">{goal.saved}</dd>
			</div>
			<div>
				<dt>Target</dt>
				<dd data-testid="goal-target">{goal.target}</dd>
			</div>
			<div>
				<dt>Left to save</dt>
				<dd data-testid="goal-left">{goal.left}</dd>
			</div>
		</dl>
	</section>
	{#if goal.reached}
		<p class="status" data-testid="goal-state">Reached. Well done!</p>
	{:else if goal.perPayday}
		<p class="status" data-testid="goal-per-payday">{goal.perPayday}</p>
	{:else if goal.by}
		<p class="muted" data-testid="goal-by">You wanted to reach it by {goal.by}.</p>
	{/if}

	{#if !goal.reached}
		<h2>Put money in</h2>
		<p class="muted">
			What you put in comes off your safe-to-spend number now. Then move that money to your savings
			yourself, so it is not left in your account.
		</p>
		<p data-testid="allowance">{data.allowance.text}</p>
		{#if data.allowance.open}
			<form method="POST" action="?/deposit">
				<div class="field-row">
					<div class="field">
						<label for="deposit-amount">Amount</label>
						<input
							id="deposit-amount"
							name="amount"
							inputmode="decimal"
							autocomplete="off"
							defaultValue={deposit?.value ?? ''}
							aria-invalid={deposit ? 'true' : undefined}
							aria-describedby={deposit ? 'deposit-problem' : undefined}
						/>
					</div>
					<button class="btn" type="submit">Put in</button>
				</div>
				{#if deposit}<p class="problem" id="deposit-problem" role="alert">{deposit.problem}</p>{/if}
			</form>
		{:else if deposit}
			<p class="problem" role="alert">{deposit.problem}</p>
		{/if}
	{/if}

	{#if data.canTakeOut}
		<h2>Take money out</h2>
		<p class="muted">
			Your safe-to-spend number does not change. The money is back in your account, and your next
			balance shows it.
		</p>
		<form method="POST" action="?/withdraw">
			<div class="field-row">
				<div class="field">
					<label for="withdraw-amount">Amount</label>
					<input
						id="withdraw-amount"
						name="amount"
						inputmode="decimal"
						autocomplete="off"
						defaultValue={withdraw?.value ?? ''}
						aria-invalid={withdraw ? 'true' : undefined}
						aria-describedby={withdraw ? 'withdraw-problem' : undefined}
					/>
				</div>
				<button class="btn secondary" type="submit">Take out</button>
			</div>
			{#if withdraw}<p class="problem" id="withdraw-problem" role="alert">
					{withdraw.problem}
				</p>{/if}
		</form>
	{/if}

	<h2 id="entries-title">What went in and out</h2>
	{#if entryProblem}<p class="problem" role="alert">{entryProblem.problem}</p>{/if}
	{#if data.entries.length === 0}
		<p class="muted" data-testid="entries-empty">Nothing yet.</p>
	{:else}
		<ul class="lines" aria-labelledby="entries-title" data-testid="entries">
			{#each data.entries as entry (entry.id)}
				<li data-testid="entry" data-kind={entry.deposit ? 'deposit' : 'withdrawal'}>
					<span class="main"
						>{entry.deposit ? 'Put in' : 'Taken out'}<span class="sub">{entry.day}</span></span
					>
					<span class="money">{entry.deposit ? '' : '-'}{entry.amount}</span>
					<form method="POST" action="?/removeEntry">
						<input type="hidden" name="entry" value={entry.id} />
						<button
							class="btn small quiet"
							type="submit"
							aria-label={`Remove: ${entry.deposit ? 'put in' : 'taken out'} ${entry.amount} on ${entry.day}`}
							>Remove</button
						>
					</form>
				</li>
			{/each}
		</ul>
	{/if}

	<h2>Change it</h2>
	<form method="POST" action="?/update">
		<div class="field">
			<label for="edit-name">Name</label>
			<input
				id="edit-name"
				name="name"
				autocomplete="off"
				maxlength="60"
				defaultValue={values.name}
				aria-invalid={problems.name ? 'true' : undefined}
				aria-describedby={problems.name ? 'edit-name-problem' : undefined}
			/>
			{#if problems.name}<p class="problem" id="edit-name-problem">{problems.name}</p>{/if}
		</div>
		<div class="field">
			<label for="edit-target">Target</label>
			<input
				id="edit-target"
				name="target"
				inputmode="decimal"
				autocomplete="off"
				defaultValue={values.target}
				aria-invalid={problems.target ? 'true' : undefined}
				aria-describedby={problems.target ? 'edit-target-problem' : undefined}
			/>
			{#if problems.target}<p class="problem" id="edit-target-problem">{problems.target}</p>{/if}
		</div>
		<DateField
			id="edit-date"
			name="date"
			label="Reach it by (optional)"
			value={values.date}
			problem={problems.date}
		/>
		<div class="actions">
			<button class="btn" type="submit">Save changes</button>
		</div>
	</form>

	<h2>{goal.reached ? 'Back to saving' : 'Reached it?'}</h2>
	<form method="POST" action={goal.reached ? '?/reopen' : '?/reach'}>
		<button class="btn secondary" type="submit"
			>{goal.reached ? 'Back to saving for it' : 'Mark it reached'}</button
		>
	</form>

	<h2>Remove it</h2>
	<!-- A details element asks first, and works without script. -->
	<form method="POST" action="?/remove">
		<details class="confirm">
			<summary>Remove this goal</summary>
			<p data-testid="remove-effect">
				Its list of what went in and out goes too. Money you put in since your last balance goes
				back to your safe-to-spend number.
			</p>
			<button class="btn danger" type="submit">Yes, remove it</button>
		</details>
	</form>
</main>

<style>
	.summary {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-6);
		align-items: center;
		margin-bottom: var(--space-4);
	}

	.facts {
		display: flex;
		flex: 1 1 12rem;
		flex-direction: column;
		gap: var(--space-3);
		margin: 0;
	}

	.facts dt {
		font-size: var(--text-sm);
		color: var(--color-text-muted);
	}

	.facts dd {
		margin: 0;
		font-size: var(--text-lg);
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}

	.status {
		margin: 0 0 var(--space-4);
		padding-left: var(--space-3);
		border-left: var(--space-1) solid var(--color-accent);
		font-weight: 600;
	}

	.lines form {
		flex: none;
	}

	.confirm summary {
		display: inline-flex;
		align-items: center;
		box-sizing: border-box;
		height: var(--control-height);
		padding: 0 var(--space-6);
		border: 1px solid var(--color-warn);
		border-radius: var(--radius-2);
		color: var(--color-warn);
		font-weight: 600;
		cursor: pointer;
		list-style: none;
	}

	.confirm summary::-webkit-details-marker {
		display: none;
	}

	.confirm[open] summary {
		margin-bottom: var(--space-3);
	}

	.confirm p {
		margin: 0 0 var(--space-3);
	}
</style>
