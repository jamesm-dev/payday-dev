<script lang="ts">
	import '#lib/styles/controls.css';
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '$app/forms';
	import DateField from '#lib/ui/DateField.svelte';
	import TagsField from '#lib/ui/TagsField.svelte';

	/**
	 * Changing or removing one expense: on its own page (`/expenses/[id]`, the way without script)
	 * and in the box over Home or the Expenses list (ExpenseBox.svelte). The page posts to its own
	 * address; the box to the expense's, with `submit` keeping a refusal in the box.
	 */
	let {
		values,
		problems = {},
		today,
		tags,
		counting,
		prefix,
		action = '',
		submit
	}: {
		values: { amount: string; note: string; date: string; tags: string };
		problems?: Record<string, string>;
		today: string;
		/** The person's tags, offered as they type. */
		tags: string[];
		/** Whether it still lowers the number (ADR-0012). */
		counting: boolean;
		/** Starts every field's id, so the box and a quick-add form can share a page. */
		prefix: string;
		/** The expense's address; empty on its own page. */
		action?: string;
		/** With script, in a box: how a save or a removal answers. */
		submit?: SubmitFunction;
	} = $props();

	/** `use:enhance` only in a box; on the page the forms post the plain way. */
	const maybeEnhance = (form: HTMLFormElement) => (submit ? enhance(form, submit) : undefined);
</script>

{#snippet removeConfirm()}
	<!-- Removing is for good, so it asks first. A details element works without script. -->
	<details class="confirm">
		<summary>Remove this expense</summary>
		{#if counting}
			<p>It is deleted, and your safe-to-spend number goes back up by its amount.</p>
		{:else}
			<p>
				It is deleted from your list. Your balance already includes it, so your safe-to-spend number
				stays the same.
			</p>
		{/if}
		<button class="btn danger" type="submit" form={`${prefix}-remove`}>Yes, remove it</button>
	</details>
{/snippet}

<p class="muted" data-testid="expense-effect">
	{#if counting}
		This is lowering your safe-to-spend number. Changing the amount or the day changes it too.
	{:else}
		Your balance already includes this, so it is not lowering your number. Changing it only changes
		your list.
	{/if}
</p>
<!-- Its own form, empty: its button sits with the others, but Enter in a field never presses it. -->
<form id={`${prefix}-remove`} method="POST" action={`${action}?/remove`} use:maybeEnhance></form>
<form method="POST" action={`${action}?/save`} use:maybeEnhance>
	<div class="field">
		<label for={`${prefix}-amount`}>Amount</label>
		<input
			id={`${prefix}-amount`}
			name="amount"
			inputmode="decimal"
			autocomplete="off"
			defaultValue={values.amount || ''}
			aria-invalid={problems.amount ? 'true' : undefined}
			aria-describedby={problems.amount ? `${prefix}-amount-problem` : undefined}
		/>
		{#if problems.amount}<p class="problem" id={`${prefix}-amount-problem`}>
				{problems.amount}
			</p>{/if}
	</div>
	<div class="field">
		<label for={`${prefix}-note`}>What was it for? <span class="optional">(optional)</span></label>
		<input
			id={`${prefix}-note`}
			name="note"
			autocomplete="off"
			defaultValue={values.note || ''}
			aria-invalid={problems.note ? 'true' : undefined}
			aria-describedby={problems.note ? `${prefix}-note-problem` : undefined}
		/>
		{#if problems.note}<p class="problem" id={`${prefix}-note-problem`}>{problems.note}</p>{/if}
	</div>
	<DateField
		id={`${prefix}-date`}
		name="date"
		label="The day you spent it"
		value={values.date || today}
		max={today}
		problem={problems.date}
	/>
	<TagsField
		suggestions={tags}
		value={values.tags ?? ''}
		id={`${prefix}-tags`}
		hint="Type a comma between tags. A new one is added to your tags."
		problem={problems.tags}
	/>
	<!-- In a box, above "Save changes", which stays at the box's foot; on the page, below it. -->
	{#if submit}{@render removeConfirm()}{/if}
	<div class="actions">
		<button class="btn" type="submit">Save changes</button>
	</div>
</form>
{#if !submit}{@render removeConfirm()}{/if}

<style>
	.confirm {
		margin-top: var(--space-6);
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
