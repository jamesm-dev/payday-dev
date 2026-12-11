<script lang="ts">
	/**
	 * The expense form in the "Add an expense" box (AddExpenseBox.svelte): an amount, what it was
	 * for, its tags, and the day (today unless changed), each field the box's full width, as on the
	 * new bill form. On the home screen it posts to `?/expense`, with or without script; with script,
	 * and on the offline page, `onsubmit` takes it first and may keep it on the phone (ADR-0029).
	 * Tags start at those used last (ADR-0031).
	 */
	import LazyDateField from '#lib/ui/LazyDateField.svelte';
	import TagsField from '#lib/ui/TagsField.svelte';

	let {
		today,
		values,
		problems = {},
		onsubmit,
		busy = false,
		tags,
		startTags = ''
	}: {
		today: string;
		values?: { amount?: string; note?: string; date?: string; tags?: string };
		problems?: Record<string, string>;
		onsubmit?: (event: SubmitEvent & { currentTarget: EventTarget & HTMLFormElement }) => void;
		busy?: boolean;
		/** The person's tag names; missing shows no tag field (a copy kept before tags existed). */
		tags?: string[];
		/** The tags it starts at, with commas between: those used last, or General. */
		startTags?: string;
	} = $props();
	const expenseValues = $derived(values);
	const expenseProblems = $derived(problems);
</script>

{#snippet dayField()}
	<summary>Another day</summary>
	<LazyDateField
		id="expense-date"
		name="date"
		label="The day you spent it"
		value={expenseValues?.date || today}
		max={today}
		problem={expenseProblems.date}
	/>
{/snippet}
<form class="quick-add" method="POST" action="?/expense" id="add-expense" {onsubmit}>
	<div class="field">
		<label for="expense-amount">Amount</label>
		<input
			id="expense-amount"
			name="amount"
			inputmode="decimal"
			autocomplete="off"
			data-autofocus
			defaultValue={expenseValues?.amount || ''}
			aria-invalid={expenseProblems.amount ? 'true' : undefined}
			aria-describedby={expenseProblems.amount ? 'expense-amount-problem' : undefined}
		/>
		{#if expenseProblems.amount}
			<p class="problem" id="expense-amount-problem">{expenseProblems.amount}</p>
		{/if}
	</div>
	<div class="field">
		<label for="expense-note">What was it for? <span class="optional">(optional)</span></label>
		<input
			id="expense-note"
			name="note"
			autocomplete="off"
			defaultValue={expenseValues?.note || ''}
			aria-invalid={expenseProblems.note ? 'true' : undefined}
			aria-describedby={expenseProblems.note ? 'expense-note-problem' : undefined}
		/>
		{#if expenseProblems.note}
			<p class="problem" id="expense-note-problem">{expenseProblems.note}</p>
		{/if}
	</div>
	{#if tags}
		<TagsField
			suggestions={tags}
			value={expenseValues?.tags ?? startTags}
			id="expense-tags"
			hint="Like Food or Travel. Type a comma between tags."
			problem={expenseProblems.tags}
		/>
	{/if}
	<!-- Unbound, like the balance panel: the day is today unless the owner opens this. -->
	{#if expenseProblems.date}
		<details class="fold" open>{@render dayField()}</details>
	{:else}
		<details class="fold">{@render dayField()}</details>
	{/if}
	<div class="actions">
		<button class="btn" type="submit" disabled={busy}>Add</button>
	</div>
</form>

<style>
	/* The box's body has its own padding: the first field starts at its top. */
	.quick-add > :first-child {
		margin-top: 0;
	}
</style>
