<script lang="ts">
	import '#lib/styles/controls.css';
	import { enhance, type SubmitFunction } from '$app/forms';

	/**
	 * Renaming or removing one tag: on its own page (`/settings/tags/[id]`, the way without script)
	 * and in the box over Settings › Tags (TagBox.svelte). The page posts to its own address; the box
	 * to the tag's, with `submit` keeping a refusal in the box.
	 */
	let {
		tag,
		value,
		problem,
		prefix,
		action = '',
		submit
	}: {
		tag: { name: string; bills: number; expenses: number };
		/** What a refused rename sent, so the field keeps it. */
		value?: string;
		problem?: string;
		/** Starts the field's id, so the box and the "New tag" field can share a page. */
		prefix: string;
		/** The tag's address; empty on its own page. */
		action?: string;
		/** With script, in a box: how a rename or a removal answers. */
		submit?: SubmitFunction;
	} = $props();

	/** `use:enhance` only in a box; on the page the forms post the plain way. */
	const maybeEnhance = (form: HTMLFormElement) => (submit ? enhance(form, submit) : undefined);

	const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
	/** "2 bills and 5 expenses", or empty when nothing has it. */
	const holders = $derived(
		[
			tag.bills > 0 ? plural(tag.bills, 'bill', 'bills') : '',
			tag.expenses > 0 ? plural(tag.expenses, 'expense', 'expenses') : ''
		]
			.filter(Boolean)
			.join(' and ')
	);
</script>

{#snippet removeConfirm()}
	<!-- Removing asks first. A details element works without script. -->
	<details class="confirm">
		<summary>Remove this tag</summary>
		<p data-testid="remove-effect">
			{#if holders}
				It comes off its {holders}, which keep their other tags. Nothing else changes.
			{:else}
				Nothing uses it, so nothing else changes.
			{/if}
		</p>
		<button class="btn danger" type="submit" form={`${prefix}-remove`}>Yes, remove it</button>
	</details>
{/snippet}

<!-- Its own form, empty: its button sits with the others, but Enter in the field never presses it. -->
<form id={`${prefix}-remove`} method="POST" action={`${action}?/remove`} use:maybeEnhance></form>
<form method="POST" action={`${action}?/rename`} use:maybeEnhance>
	<div class="field">
		<label for={`${prefix}-name`}>Name</label>
		<input
			id={`${prefix}-name`}
			name="name"
			autocomplete="off"
			maxlength="30"
			data-autofocus
			defaultValue={value ?? tag.name}
			aria-invalid={problem ? 'true' : undefined}
			aria-describedby={problem ? `${prefix}-name-problem` : `${prefix}-name-hint`}
		/>
		{#if problem}
			<p class="problem" id={`${prefix}-name-problem`} role="alert">{problem}</p>
		{:else}
			<small class="hint" id={`${prefix}-name-hint`}>Its bills and expenses keep the tag.</small>
		{/if}
	</div>
	<!-- In a box, above "Save", which stays at the box's foot; on the page, below it. -->
	{#if submit}{@render removeConfirm()}{/if}
	<div class="actions">
		<button class="btn" type="submit">Save</button>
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
