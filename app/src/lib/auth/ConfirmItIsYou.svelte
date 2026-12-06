<script lang="ts">
	import '#lib/styles/controls.css';
	import { enhance } from '$app/forms';
	import { pushState, replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { SvelteURLSearchParams } from 'svelte/reactivity';
	import { page } from '$app/state';
	import { confirmWithPasskey, PasskeyError } from '#lib/auth/passkey-client.ts';
	import Modal from '#lib/ui/Modal.svelte';
	import Notice from '#lib/ui/Notice.svelte';

	/*
	 * "Confirm it is you": proving it is the owner again, by password or by this device, before
	 * something sensitive. Any page can use it: give it `confirmBox` from the page's load
	 * (`confirmBoxData` in #lib/server/auth/confirmBox.ts). It opens in place, on that page, and
	 * the page it came from is where the person lands after confirming.
	 *
	 * The page's data carries `confirmed` already; show the button only while it is false.
	 *
	 * It posts to Settings > Security's `confirm` action with the page to come back to. The server
	 * only follows a same-site path. With a script, a wrong password shows inside the box. Without
	 * one, the button is a form that asks for the page again with `?confirm`, which the server
	 * renders with the box open; a wrong password comes back to it as `?confirm=<code>`.
	 *
	 * A page may show several triggers but only one box: the others pass `modal={false}`.
	 *
	 * A trigger shown only until the person has confirmed goes away the moment they do, so it must not
	 * draw the box: the open box would be taken off the page instead of closed, which crashes Safari
	 * (WebKit). And a box inside a sentence's <p> is not valid HTML: the browser moves it out, and the
	 * page's script then finds a page it did not draw. Such pages pass `modal={false}` to every
	 * trigger and draw the box once with `trigger="none"`, outside any <p> and any `{#if}`, with
	 * `confirmed` so it never opens once there is nothing left to confirm.
	 */
	let {
		box,
		trigger = 'button',
		modal = true,
		confirmed = false,
		label = 'Confirm it is you',
		id = 'confirm-it-is-you'
	}: {
		box: { password: boolean; passkeys: boolean; google: boolean; problem: string | null };
		/** A button of its own, a link inside a sentence, or none (the box only). */
		trigger?: 'button' | 'link' | 'none';
		/** Whether this one draws the box. Exactly one on a page should. */
		modal?: boolean;
		/** This session has confirmed already: the box stays closed. */
		confirmed?: boolean;
		label?: string;
		id?: string;
	} = $props();

	// The page as it is without the box: where it comes back to, and what closing returns to.
	const home = $derived.by(() => {
		const params = new SvelteURLSearchParams(page.url.search);
		params.delete('confirm');
		const search = params.toString();
		return page.url.pathname + (search ? `?${search}` : '');
	});
	const openHref = $derived(home + (home.includes('?') ? '&' : '?') + 'confirm');

	let dismissed = $state(false);
	const open = $derived(
		!confirmed &&
			(page.state.confirming === true || (!dismissed && page.url.searchParams.has('confirm')))
	);

	let busy = $state(false);
	let typedProblem = $state('');
	let formElement = $state<HTMLFormElement>();
	// A refusal made without a script comes with the page; one made with a script shows from here.
	const problem = $derived(typedProblem || (page.state.confirming ? '' : (box.problem ?? '')));

	function openBox(event: Event) {
		event.preventDefault();
		dismissed = false;
		typedProblem = '';
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- home is this page's own path, then adds ?confirm
		pushState(openHref, { confirming: true });
	}

	function closeBox() {
		if (page.state.confirming) {
			history.back();
		} else {
			dismissed = true;
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- home is this page's own path
			replaceState(home, {});
		}
	}

	const confirmAction = $derived(`${resolve('/settings/security')}?/confirm`);

	/** A full load that replaces this page in the history, only ever within this site. */
	function goOn(to: string) {
		const url = new URL(to, window.location.href);
		window.location.replace(url.origin === window.location.origin ? url.href : '/');
	}

	async function confirmWithDevice() {
		busy = true;
		typedProblem = '';
		try {
			await confirmWithPasskey();
			// This page again, now confirmed, as after a password (see the form below).
			goOn(home);
		} catch (error) {
			typedProblem = error instanceof PasskeyError ? error.message : 'Something went wrong.';
			busy = false;
		}
	}

	const googleHref = $derived(resolve('/settings/security/google') + '?intent=confirm');
	const nothing = $derived(!box.password && !box.passkeys && !box.google);
</script>

{#if trigger === 'button'}
	<!-- A button, as it opens a box; without a script, the page again with the box open. -->
	<form method="GET" action={home} onsubmit={openBox} class="trigger">
		{#each [...page.url.searchParams].filter(([key]) => key !== 'confirm') as [key, value], index (index)}
			<input type="hidden" name={key} {value} />
		{/each}
		<input type="hidden" name="confirm" value="" />
		<button class="btn secondary" type="submit" aria-haspopup="dialog" aria-controls={id}>
			{label}
		</button>
	</form>
{:else if trigger === 'link'}
	<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- openHref is this page's own path, then adds ?confirm -->
	<a href={openHref} onclick={openBox} aria-haspopup="dialog" aria-controls={id}>{label}</a>
{/if}

{#if modal}
	<Modal {id} title="Confirm it is you" {open} closeHref={home} onclose={closeBox}>
		<p class="muted">
			Adding or removing a device, making new recovery codes, changing what you sign in with, or
			deleting or downloading your data needs you to confirm it is you.
		</p>
		{#if nothing}
			<Notice tone="caution" role="status">
				<p>You have no password, device or Google account to confirm with yet.</p>
			</Notice>
		{/if}
		{#if box.password}
			<form
				method="POST"
				action={confirmAction}
				bind:this={formElement}
				use:enhance={() => {
					busy = true;
					typedProblem = '';
					return async ({ result }) => {
						if (result.type === 'redirect') {
							// Back to this page, now confirmed, replacing the box's own history entry. A full
							// load, as the sign-in page does: a client-side goto() here, with the box open,
							// crashed WebKit (Safari). The button stays busy until the page is replaced.
							goOn(result.location);
						} else {
							busy = false;
							typedProblem =
								result.type === 'failure' && typeof result.data?.message === 'string'
									? result.data.message
									: 'Something went wrong. Please try again.';
							formElement?.reset();
							formElement?.querySelector<HTMLElement>('input[name="password"]')?.focus();
						}
					};
				}}
			>
				<input type="hidden" name="next" value={home} />
				<label class="field">
					<span>Password</span>
					<input
						name="password"
						type="password"
						autocomplete="current-password"
						spellcheck="false"
						autocapitalize="off"
						required
						aria-invalid={problem ? 'true' : undefined}
						aria-describedby={problem ? `${id}-problem` : undefined}
					/>
				</label>
				<div class="actions">
					<button class="btn" type="submit" disabled={busy}>Confirm with your password</button>
				</div>
			</form>
		{/if}
		{#if box.passkeys || box.google}
			<div class="actions">
				{#if box.passkeys}
					<button class="btn secondary" type="button" onclick={confirmWithDevice} disabled={busy}>
						Confirm with this device's PIN, fingerprint or face
					</button>
				{/if}
				{#if box.google}
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- googleHref resolves it, then adds ?intent= -->
					<a class="btn secondary" href={googleHref} data-sveltekit-reload>Confirm with Google</a>
				{/if}
			</div>
		{/if}
		{#if problem}
			<Notice tone="danger" role="alert" id={`${id}-problem`}><p>{problem}</p></Notice>
		{/if}
	</Modal>
{/if}

<style>
	.trigger {
		display: inline;
	}

	a:not(.btn) {
		color: var(--color-accent);
	}

	.actions {
		margin-top: var(--space-3);
	}

	form > .field {
		margin: 0 0 var(--space-3);
	}

	p {
		margin: 0 0 var(--space-3);
	}
</style>
