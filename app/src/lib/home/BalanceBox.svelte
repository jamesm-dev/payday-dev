<script lang="ts">
	import '#lib/styles/controls.css';
	import '#lib/styles/modal.css';
	import DateField from '#lib/ui/DateField.svelte';
	import Modal from '#lib/ui/Modal.svelte';

	/**
	 * "Update my balance" in a box over the home screen, opened by the pencil beside the number, the
	 * button in the out-of-date warning, or "Add your balance" when there is none. A plain form that
	 * posts to `?/balance`, with or without script, so a save is a full page load. Home does not load
	 * it with its first JavaScript (its 60 KB budget, SPECS): its +page.ts imports it when the page
	 * opens with the box (`?balance`, or a refused save), and a tap does otherwise.
	 */
	let {
		open,
		closeHref,
		onclose,
		today,
		values,
		problems = {}
	}: {
		open: boolean;
		/** The home screen without the box, for its close link when there is no script. */
		closeHref: string;
		onclose: () => void;
		today: string;
		/** What was typed in a refused save. */
		values?: { amount?: string; asOf?: string };
		problems?: Record<string, string>;
	} = $props();
</script>

<Modal id="update-balance" title="Update my balance" {open} {closeHref} {onclose}>
	<form method="POST" action="?/balance">
		<p class="muted lead">Look at your bank app and type in what it says today.</p>
		<div class="field">
			<label for="balance-amount">Balance in your account</label>
			<input
				id="balance-amount"
				name="amount"
				inputmode="decimal"
				autocomplete="off"
				data-autofocus
				defaultValue={values?.amount || ''}
				aria-invalid={problems.amount ? 'true' : undefined}
				aria-describedby={problems.amount ? 'balance-amount-problem' : undefined}
			/>
			{#if problems.amount}
				<p class="problem" id="balance-amount-problem">{problems.amount}</p>
			{/if}
		</div>
		<DateField
			id="balance-asOf"
			name="asOf"
			label="True on"
			value={values?.asOf || today}
			max={today}
			problem={problems.asOf}
		/>
		<div class="actions">
			<button class="btn" type="submit">Save balance</button>
		</div>
	</form>
</Modal>

<style>
	.lead {
		margin-top: 0;
	}
</style>
