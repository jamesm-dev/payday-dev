<script lang="ts">
	import '#lib/styles/controls.css';
	import '#lib/styles/modal.css';
	import type { ComponentProps } from 'svelte';
	import Modal from '#lib/ui/Modal.svelte';
	import QuickAdd from './QuickAdd.svelte';

	/**
	 * "Add an expense" in a box over the page, so each field, tags too, has the whole width (as on
	 * the new bill form). The same box on Home and on the offline page. Home does not load it with
	 * its first JavaScript (its 60 KB budget, SPECS): its +page.ts imports it when the page opens
	 * with the box, and the Add an expense button does on a tap.
	 */
	let {
		open,
		closeHref,
		onclose,
		...form
	}: ComponentProps<typeof QuickAdd> & {
		open: boolean;
		/** The page without the box, for its close link when there is no script. */
		closeHref: string;
		onclose: () => void;
	} = $props();
</script>

<Modal id="add-expense-box" title="Add an expense" {open} {closeHref} {onclose}>
	<QuickAdd {...form} />
</Modal>
