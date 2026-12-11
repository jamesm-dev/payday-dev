<script lang="ts">
	import '#lib/styles/controls.css';
	import '#lib/styles/modal.css';
	import { untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import Modal from '#lib/ui/Modal.svelte';
	import { WENT_WRONG, boxSubmit } from '#lib/ui/boxSubmit.ts';
	import TagForms from './TagForms.svelte';

	export type TagInBox = { id: number; name: string; bills: number; expenses: number };

	/**
	 * One tag in a box over Settings › Tags, opened from its row, to rename or remove it. A refusal
	 * stays in the box; a rename or a removal loads the list again. Without script the row is a plain
	 * link to the tag's own page.
	 */
	let { tag, onclose }: { tag?: TagInBox; onclose: () => void } = $props();

	/**
	 * The last one shown, so the box keeps its words while it slides away. Raw, and read untracked
	 * below: a deep copy would be a new object on every write, and the effect would run forever.
	 */
	let shown = $state.raw<TagInBox>();
	/** What a refused rename sent back, for the tag it was for. */
	let refused = $state<{ id: number; value?: string; problem: string }>();
	$effect(() => {
		if (!tag) return;
		const next = tag;
		untrack(() => {
			if (shown?.id !== next.id) refused = undefined;
			shown = next;
		});
	});

	const answer = (id: number) =>
		boxSubmit(resolve('/settings/tags'), (data) => {
			const sent = data as { value?: string; problem?: string } | undefined;
			refused = { id, value: sent?.value, problem: sent?.problem ?? WENT_WRONG };
		});
	const mine = $derived(shown && refused?.id === shown.id ? refused : undefined);
</script>

<Modal
	id="change-tag"
	title="Change this tag"
	open={tag !== undefined}
	closeHref={resolve('/settings/tags')}
	{onclose}
>
	{#if shown}
		<p class="what"><strong>{shown.name}</strong></p>
		{#key shown.id}
			<TagForms
				tag={shown}
				value={mine?.value}
				problem={mine?.problem}
				prefix="change-tag"
				action={resolve('/settings/tags/[id]', { id: String(shown.id) })}
				submit={answer(shown.id)}
			/>
		{/key}
	{/if}
</Modal>

<style>
	.what {
		margin: 0 0 var(--space-2);
	}
</style>
