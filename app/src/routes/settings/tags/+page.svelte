<script lang="ts">
	import '#lib/styles/controls.css';
	import { pushState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import TagBox, { type TagInBox } from '#lib/tags/TagBox.svelte';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	/**
	 * A tap on a tag, with script: its rename and remove forms in a box over the list, with a history
	 * entry at its address, so Back closes it. With a modifier key (a new tab) it stays a plain link.
	 */
	function openTag(
		event: MouseEvent & { currentTarget: EventTarget & HTMLAnchorElement },
		tag: TagInBox
	) {
		if (event.defaultPrevented || event.button !== 0) return;
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		event.preventDefault();
		pushState(resolve('/settings/tags/[id]', { id: String(tag.id) }), {
			tag: { id: tag.id, name: tag.name, bills: tag.bills, expenses: tag.expenses }
		});
	}
	const problem = $derived(form?.add?.problem);

	/** "2 bills and 5 expenses", "1 bill", "Not used yet". */
	function use(t: { bills: number; expenses: number }): string {
		const parts = [];
		if (t.bills > 0) parts.push(`${t.bills} ${t.bills === 1 ? 'bill' : 'bills'}`);
		if (t.expenses > 0) parts.push(`${t.expenses} ${t.expenses === 1 ? 'expense' : 'expenses'}`);
		return parts.length > 0 ? `On ${parts.join(' and ')}` : 'Not used yet';
	}
</script>

<svelte:head>
	<title>Tags - Payday</title>
</svelte:head>

<main class="page">
	<PageHeader
		title="Tags"
		back={{ href: resolve('/settings'), label: 'Settings' }}
		description="A tag says what a bill or an expense is for, like Food or Health. Choose one when you add or change one."
	/>

	<form method="POST" action="?/add">
		<div class="field-row">
			<div class="field">
				<label for="tag-name">New tag</label>
				<input
					id="tag-name"
					name="name"
					autocomplete="off"
					maxlength="30"
					placeholder="Like Pets or School"
					defaultValue={form?.add?.value ?? ''}
					aria-invalid={problem ? 'true' : undefined}
					aria-describedby={problem ? 'tag-name-problem' : undefined}
				/>
			</div>
			<button class="btn" type="submit">Add tag</button>
		</div>
		{#if problem}<p class="problem" id="tag-name-problem" role="alert">{problem}</p>{/if}
	</form>

	<h2 id="tags-title">Your tags</h2>
	{#if data.tags.length === 0}
		<p class="muted" data-testid="tags-empty">No tags yet. Add one above.</p>
	{:else}
		<ul class="lines" aria-labelledby="tags-title" data-testid="tags">
			{#each data.tags as t (t.id)}
				<li>
					<a
						class="row"
						href={resolve('/settings/tags/[id]', { id: String(t.id) })}
						onclick={(event) => openTag(event, t)}
					>
						<span class="main">{t.name}<span class="sub">{use(t)}</span></span>
					</a>
				</li>
			{/each}
		</ul>
	{/if}

	<TagBox tag={page.state.tag} onclose={() => history.back()} />
</main>

<style>
	h2 {
		margin: var(--space-10) 0 var(--space-2);
	}
</style>
