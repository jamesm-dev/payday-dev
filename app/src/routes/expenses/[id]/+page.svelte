<script lang="ts">
	import '#lib/styles/controls.css';
	import { resolve } from '$app/paths';
	import ExpenseForm from '#lib/expenses/ExpenseForm.svelte';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import type { PageProps } from './$types';

	/*
	 * One expense on a page of its own: what a tap on it opens without script, and what its address
	 * shows. With script the tap opens the same form in a box over the page (ExpenseBox.svelte).
	 */
	let { data, form }: PageProps = $props();
</script>

<svelte:head>
	<title>{data.name} - Payday</title>
</svelte:head>

<main class="page">
	<PageHeader
		title={data.name}
		back={{ href: resolve('/expenses'), label: 'Expenses' }}
		description={data.summary}
	/>

	<h2>Change this expense</h2>
	<ExpenseForm
		values={form?.values ?? data.values}
		problems={form?.problems ?? {}}
		today={data.today}
		tags={data.tags}
		counting={data.counting}
		prefix="expense"
	/>
</main>
