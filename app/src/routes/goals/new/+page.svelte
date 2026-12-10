<script lang="ts">
	import '#lib/styles/controls.css';
	import { resolve } from '$app/paths';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import DateField from '#lib/ui/DateField.svelte';
	import type { PageProps } from './$types';

	let { form }: PageProps = $props();
	const values = $derived(form?.values ?? { name: '', target: '', date: '' });
	const problems = $derived<Record<string, string | undefined>>(form?.problems ?? {});
</script>

<svelte:head>
	<title>Add a goal - Payday</title>
</svelte:head>

<main class="page">
	<PageHeader title="Add a goal" back={{ href: resolve('/goals'), label: 'Goals' }} />
	<form method="POST">
		{#if problems.form}<p class="problem" role="alert">{problems.form}</p>{/if}
		<div class="field">
			<label for="goal-name">What are you saving for?</label>
			<input
				id="goal-name"
				name="name"
				autocomplete="off"
				maxlength="60"
				placeholder="Like New phone"
				defaultValue={values.name}
				aria-invalid={problems.name ? 'true' : undefined}
				aria-describedby={problems.name ? 'goal-name-problem' : undefined}
			/>
			{#if problems.name}<p class="problem" id="goal-name-problem">{problems.name}</p>{/if}
		</div>
		<div class="field">
			<label for="goal-target">How much does it cost?</label>
			<input
				id="goal-target"
				name="target"
				inputmode="decimal"
				autocomplete="off"
				defaultValue={values.target}
				aria-invalid={problems.target ? 'true' : undefined}
				aria-describedby={problems.target ? 'goal-target-problem' : 'goal-target-hint'}
			/>
			{#if problems.target}
				<p class="problem" id="goal-target-problem">{problems.target}</p>
			{:else}
				<small class="hint" id="goal-target-hint">Numbers only, like 450 or 1,200.50</small>
			{/if}
		</div>
		<DateField
			id="goal-date"
			name="date"
			label="Reach it by (optional)"
			value={values.date}
			hint="With a day, Payday shows how much to put in each payday."
			problem={problems.date}
		/>
		<div class="actions">
			<button class="btn" type="submit">Save</button>
		</div>
	</form>
</main>
