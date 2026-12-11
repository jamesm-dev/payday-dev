<script lang="ts">
	import '#lib/styles/controls.css';
	import { resolve } from '$app/paths';
	import Notice from '#lib/ui/Notice.svelte';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import ItemFields from '#lib/schedule/ItemFields.svelte';
	import LabelFields from '#lib/schedule/LabelFields.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const TITLES = {
		income: 'Edit this pay',
		bill: 'Edit this bill',
		'loan-payment': 'Edit this loan payment'
	};
	const problems = $derived(form?.problems ?? {});
</script>

<svelte:head>
	<title>{TITLES[data.item.kind]} - Payday</title>
</svelte:head>

<main class="page">
	<PageHeader
		title={TITLES[data.item.kind]}
		back={{ href: resolve('/schedule/[id]', { id: data.item.id }), label: data.item.name }}
	/>
	{#if data.mainRule && problems.repeat}
		<Notice tone="danger" role="alert"><p>{problems.repeat}</p></Notice>
	{/if}
	<form method="POST" class="item-form">
		<ItemFields
			kind={data.item.kind}
			values={form?.values ?? data.values}
			{problems}
			mainRule={data.mainRule ?? undefined}
		/>
		{#if data.item.kind !== 'income'}
			<LabelFields
				values={form?.labels ?? data.labels}
				groups={data.groups}
				tags={data.tags}
				{problems}
			/>
		{/if}
		<div class="actions">
			<button class="btn" type="submit">Save changes</button>
		</div>
	</form>
</main>
