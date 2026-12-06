<script lang="ts">
	import '#lib/styles/controls.css';

	/**
	 * Where a payment stands, on the left of its row. Paid in full: the Payday check, green. Part
	 * paid: the same check, grey. Still to pay: an empty ring. Decoration only: the row's words say
	 * the same thing ("Paid early on …", "… left of …"). Its look is `svg.check` in controls.css.
	 * The home screen draws the same markup inline: a component shared with the Plan would cost it
	 * a script file of its own, against its 60 KB budget.
	 */
	let { state }: { state: 'paid' | 'part' | 'due' } = $props();
</script>

<svg class="check {state}" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
	{#if state === 'due'}
		<circle cx="12" cy="12" r="9.25" />
	{:else}
		<circle cx="12" cy="12" r="10" />
		<path d="M8 12.5 11 15.5 16.5 9" />
	{/if}
</svg>
