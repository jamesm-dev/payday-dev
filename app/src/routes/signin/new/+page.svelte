<script lang="ts">
	import '#lib/styles/controls.css';
	import { untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import RecoveryCodes from '#lib/auth/RecoveryCodes.svelte';
	import RecoveryCodesDownload from '#lib/auth/RecoveryCodesDownload.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const title = 'Save your recovery codes · Payday';
	// Kept so a re-run of the load cannot drop them: they are shown exactly once.
	const codes = untrack(() => data.codes);
</script>

<svelte:head>
	<title>{title}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<main class="page signin">
	<h1>Save your recovery codes</h1>
	<p>
		If you forget your password, these codes are the only way back in. Payday cannot reset a
		password by email. Each code works once.
	</p>
	<p>
		<strong>This is the only time they are shown.</strong> Write them down or keep them somewhere safe.
	</p>
	<RecoveryCodes {codes} />
	<a class="btn wide" href={resolve('/setup')} data-sveltekit-reload>Continue</a>
	<RecoveryCodesDownload {codes} />
	<p class="legal">
		<a href={resolve('/privacy')}>Privacy notice</a> · <a href={resolve('/terms')}>Terms of use</a>
	</p>
</main>

<style>
	.signin {
		display: flex;
		flex-direction: column;
		max-width: 24rem;
		padding: var(--space-16) var(--space-5) var(--space-12);
	}

	@media (min-width: 48rem) {
		.signin {
			justify-content: center;
			min-height: 100dvh;
			padding: var(--space-12) var(--space-5);
		}
	}

	.legal {
		margin: var(--space-8) 0 0;
		color: var(--color-text-muted);
		font-size: var(--text-sm);
		text-align: center;
	}

	.legal a {
		color: inherit;
		text-decoration: underline;
	}
</style>
