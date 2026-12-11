<script lang="ts">
	import '#lib/styles/controls.css';
	import '#lib/styles/modal.css';
	import { untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import Modal from '#lib/ui/Modal.svelte';
	import { WENT_WRONG, boxSubmit } from '#lib/ui/boxSubmit.ts';
	import ExpenseForm from './ExpenseForm.svelte';
	import type { ExpenseInBox } from './openExpense.ts';

	/**
	 * One expense in a box over Home or the Expenses list, opened from its row (openExpense.ts), to
	 * change or remove it. A refusal stays in the box; a save or a removal loads the page under it
	 * again. Without script the row is a plain link to the expense's own page.
	 */
	let { expense, onclose }: { expense?: ExpenseInBox; onclose: () => void } = $props();

	/**
	 * The last one shown, so the box keeps its words while it slides away. Raw, and read untracked
	 * below: a deep copy would be a new object on every write, and the effect would run forever.
	 */
	let shown = $state.raw<ExpenseInBox>();
	/** What a refused save sent back, for the expense it was for. */
	let refused = $state<{
		id: number;
		values?: ExpenseInBox['values'];
		problems: Record<string, string>;
	}>();
	$effect(() => {
		if (!expense) return;
		const next = expense;
		untrack(() => {
			if (shown?.id !== next.id) refused = undefined;
			shown = next;
		});
	});

	const answer = (id: number, back: string) =>
		boxSubmit(back, (data) => {
			const sent = data as
				{ values?: ExpenseInBox['values']; problems?: Record<string, string> } | undefined;
			refused = { id, values: sent?.values, problems: sent?.problems ?? { amount: WENT_WRONG } };
		});
	const mine = $derived(shown && refused?.id === shown.id ? refused : undefined);
</script>

<Modal
	id="change-expense"
	title="Change this expense"
	open={expense !== undefined}
	closeHref={shown?.back ?? resolve('/')}
	{onclose}
>
	{#if shown}
		<p class="what"><strong>{shown.name}</strong> · {shown.summary}</p>
		{#key shown.id}
			<ExpenseForm
				values={mine?.values ?? shown.values}
				problems={mine?.problems ?? {}}
				today={shown.today}
				tags={shown.tags}
				counting={shown.counting}
				prefix="change"
				action={resolve('/expenses/[id]', { id: String(shown.id) })}
				submit={answer(shown.id, shown.back)}
			/>
		{/key}
	{/if}
</Modal>

<style>
	.what {
		margin: 0 0 var(--space-2);
	}
</style>
