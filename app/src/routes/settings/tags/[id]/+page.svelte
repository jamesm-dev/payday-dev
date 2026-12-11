<script lang="ts">
	import '#lib/styles/controls.css';
	import { resolve } from '$app/paths';
	import TagForms from '#lib/tags/TagForms.svelte';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import type { PageProps } from './$types';

	/*
	 * One tag on a page of its own: what a tap on it opens without script, and what its address shows.
	 * With script the tap opens the same forms in a box over the list (TagBox.svelte).
	 */
	let { data, form }: PageProps = $props();
</script>

<svelte:head>
	<title>{data.tag.name} - Payday</title>
</svelte:head>

<main class="page">
	<PageHeader title={data.tag.name} back={{ href: resolve('/settings/tags'), label: 'Tags' }} />

	<TagForms tag={data.tag} value={form?.value} problem={form?.problem} prefix="tag" />
</main>
