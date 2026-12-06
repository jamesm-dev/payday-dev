<script lang="ts">
	import '#lib/styles/controls.css';
	import Notice from '#lib/ui/Notice.svelte';
	import { invalidateAll, pushState, replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import ConfirmItIsYou from '#lib/auth/ConfirmItIsYou.svelte';
	import Modal from '#lib/ui/Modal.svelte';
	import RecoveryCodes from '#lib/auth/RecoveryCodes.svelte';
	import RecoveryCodesDownload from '#lib/auth/RecoveryCodesDownload.svelte';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import { confirmWithPasskey, createPasskey, PasskeyError } from '#lib/auth/passkey-client.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let busy = $state(false);
	let problem = $state('');
	let added = $state(false);
	let nickname = $state('');

	// A refused "start over": the reason shows in its own card, and marks the word's field when the
	// word was what was wrong.
	const eraseProblem = $derived(form && 'erase' in form ? form.erase : null);
	const eraseField = $derived(Boolean(form && 'field' in form && form.field === 'confirm'));

	// What the email form last said: a refusal, with the field it belongs to, or that it was saved.
	const emailProblem = $derived(form && 'emailMessage' in form ? form.emailMessage : null);
	const emailSaved = $derived(Boolean(form && 'done' in form && form.done === 'email'));
	const emailField = $derived(form && 'emailField' in form ? form.emailField : null);
	// What was typed in a refused change, so it is not lost.
	const typedEmail = $derived(form && 'typedEmail' in form ? form.typedEmail : '');

	/*
	 * The change-email form is in a box over the page, opened by the pencil on the "How you sign in"
	 * card. It is open when the page was asked for it (`?email`: the pencil without a script, or a
	 * reload), when a change in it was refused, or when the pencil opened it with a script, which
	 * adds a history entry so the back button closes it.
	 */
	const self = resolve('/settings/security');
	let emailDismissed = $state(false);
	const changingEmail = $derived(
		page.state.changingEmail === true ||
			(!emailDismissed && (page.url.searchParams.has('email') || emailProblem !== null))
	);

	function openEmail(event: SubmitEvent) {
		event.preventDefault();
		emailDismissed = false;
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- self is resolve()d, then adds ?email
		pushState(`${self}?email`, { changingEmail: true });
	}

	function closeEmail() {
		if (page.state.changingEmail) {
			history.back();
		} else {
			emailDismissed = true;
			replaceState(self, {});
		}
	}
	const googleProblem = $derived(form && 'googleMessage' in form ? form.googleMessage : null);
	const googleDone = $derived(Boolean(form && 'done' in form && form.done === 'disconnectGoogle'));
	const endedOthers = $derived(
		form && 'done' in form && form.done === 'signoutOthers' && 'ended' in form ? form.ended : null
	);
	const methods = $derived(
		[
			data.hasPassword ? 'your password' : null,
			data.google?.connected ? 'Google' : null,
			data.passkeys.length > 0 ? "this device's PIN, fingerprint or face" : null
		]
			.filter(Boolean)
			.join(' and ')
	);

	// The time actually left, rounded up to whole minutes ("5 minutes" right after a password check).
	const minutesLeft = $derived(Math.max(1, Math.ceil(data.confirmedMsLeft / 60_000)));
	const confirmedText = $derived(
		minutesLeft >= 5
			? 'Confirmed. This lasts 5 minutes.'
			: `Confirmed. This lasts ${minutesLeft} more ${minutesLeft === 1 ? 'minute' : 'minutes'}.`
	);
	// With no password and no device, a confirmation can only have been made with Google.
	const googleOnlyConfirmation = $derived(
		Boolean(data.google?.connected) && !data.hasPassword && data.passkeys.length === 0
	);
	const googleHref = (intent: 'connect' | 'confirm') =>
		resolve('/settings/security/google') + '?intent=' + intent;

	async function addPasskey() {
		busy = true;
		problem = '';
		added = false;
		try {
			// A device that can unlock Payday hands over the account, so a session alone may not add one.
			// Unless this session just confirmed it is the owner, or signed in with a recovery code (the
			// way back in), confirm with this device first. Someone without a device yet confirms with
			// the password, in the form above.
			if (!data.canAdd) {
				if (data.passkeys.length === 0) {
					throw new PasskeyError(
						'Confirm with your password in the box above first, then add this device.'
					);
				}
				await confirmWithPasskey();
			}
			await createPasskey(nickname || 'This device');
			nickname = '';
			added = true;
			await invalidateAll();
		} catch (error) {
			problem = error instanceof PasskeyError ? error.message : 'Something went wrong.';
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head>
	<title>Security · Payday</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<main class="page">
	<PageHeader title="Security" back={{ href: resolve('/settings'), label: 'Settings' }} />

	<section class="card" aria-labelledby="how-title">
		<div class="card-head">
			<h2 id="how-title">How you sign in</h2>
			<!-- A button, as it opens a box; without a script, the page again with the box open. -->
			<form method="GET" action={self} onsubmit={openEmail}>
				<input type="hidden" name="email" value="" />
				<button
					class="icon-btn"
					type="submit"
					aria-label={data.email ? 'Change your email' : 'Add your email'}
					aria-haspopup="dialog"
					aria-controls="change-email"
				>
					<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
						<path d="M4 20h4L19 9l-4-4L4 16z" />
						<path d="M13.5 6.5l4 4" />
					</svg>
				</button>
			</form>
		</div>
		<p>
			You sign in with {methods || 'nothing yet. Set a password below'}.
		</p>
		<p>
			Your email: <strong data-testid="owner-email">{data.email ?? 'not added yet'}</strong>
		</p>
		{#if emailSaved}
			<Notice tone="done" role="status"
				><p>Email saved. Use it, and your password, to sign in.</p></Notice
			>
		{/if}
	</section>

	<section class="card">
		<h2>Password</h2>
		<p class="muted">
			{data.hasPassword
				? 'Your password opens Payday on any device.'
				: 'You have no password yet. Set one: it opens Payday on any device.'}
		</p>
		<div class="actions">
			<a class="btn secondary" href={resolve('/settings/security/password')}>
				{data.hasPassword ? 'Change password' : 'Set a password'}
			</a>
		</div>
	</section>

	<section class="card" id="confirm">
		<h2>Confirm it is you</h2>
		{#if data.confirmed}
			<Notice tone="done" role="status"><p>{confirmedText}</p></Notice>
			{#if googleOnlyConfirmation}
				<p class="muted">
					Confirming with Google is a weaker check than a password, so it lasts a shorter time.
				</p>
			{/if}
		{:else}
			<p class="muted">
				Adding or removing a device, making new recovery codes, or starting over needs you to
				confirm it is you.
			</p>
			<div class="actions">
				<ConfirmItIsYou box={data.confirmBox} modal={false} />
			</div>
		{/if}
		{#if form && 'message' in form && form.message}
			<Notice tone="danger" role="alert"><p>{form.message}</p></Notice>
		{/if}
	</section>

	{#if data.google}
		<section class="card" id="google" aria-labelledby="google-title">
			<h2 id="google-title">Google</h2>
			{#if data.google.connected}
				<p>Connected to Google. You can use it to sign in.</p>
				<p class="muted">
					You can disconnect it if you still have a password or a device to sign in with.
				</p>
				<form method="POST" action="?/disconnectGoogle">
					<div class="actions">
						<button class="btn danger" type="submit">Disconnect Google</button>
					</div>
				</form>
				{#if !data.confirmed}
					<p class="muted">
						<ConfirmItIsYou box={data.confirmBox} trigger="link" modal={false} /> first.
					</p>
				{/if}
			{:else}
				<p class="muted">
					Connect your Google account to sign in with it. Payday keeps only its account number and
					email.
				</p>
				{#if data.google.canConnect}
					<div class="actions">
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- googleHref() resolves it, then adds ?intent= -->
						<a class="btn secondary" href={googleHref('connect')} data-sveltekit-reload>
							Connect Google
						</a>
					</div>
				{:else}
					<p class="muted">
						<ConfirmItIsYou box={data.confirmBox} trigger="link" modal={false} /> first, then connect
						Google.
					</p>
				{/if}
			{/if}
			{#if googleProblem}
				<Notice tone="danger" role="alert"><p>{googleProblem}</p></Notice>
			{/if}
			{#if googleDone}
				<Notice tone="done" role="status"
					><p>Google is disconnected. Your other devices were signed out.</p></Notice
				>
			{/if}
		</section>
	{/if}

	<section class="card">
		<h2>Devices that unlock with a PIN, fingerprint or face</h2>
		<p class="muted">
			Optional (a passkey). A device you add can open Payday without typing the password. Phones
			from Apple and Google do not share them, so add each device you want.
			{#if data.hasPassword}
				Your password always works, so you can remove any of them.
			{:else}
				You have no password yet, so the last device stays until you set one.
			{/if}
		</p>
		{#if data.passkeys.length === 0}
			<p class="muted">No devices added yet.</p>
		{/if}

		<ul class="passkeys">
			{#each data.passkeys as passkey (passkey.id)}
				<li class="passkey" data-testid="passkey">
					<form method="POST" action="?/rename" class="field-row">
						<input type="hidden" name="id" value={passkey.id} />
						<label class="field">
							<span>Name</span>
							<input name="nickname" defaultValue={passkey.nickname} maxlength="40" required />
						</label>
						<button class="btn secondary" type="submit">Rename</button>
					</form>
					<p class="muted">
						Added {passkey.addedOn} · Last used {passkey.lastUsedOn ?? 'never'}
					</p>
					{#if !data.hasPassword && data.passkeys.length <= 1}
						<p class="muted">
							<a href={resolve('/settings/security/password')}>Set a password first</a>, then you
							can remove this device.
						</p>
					{:else}
						<form method="POST" action="?/remove">
							<input type="hidden" name="id" value={passkey.id} />
							<button
								class="btn danger small"
								type="submit"
								aria-label="Remove this device: {passkey.nickname}"
							>
								Remove this device
							</button>
						</form>
					{/if}
				</li>
			{/each}
		</ul>
	</section>

	<section class="card">
		<h2>Add this device</h2>
		<div class="field-row">
			<label class="field">
				<span>Name this device</span>
				<input bind:value={nickname} maxlength="40" placeholder="Laptop" autocomplete="off" />
			</label>
			<button class="btn" type="button" onclick={addPasskey} disabled={busy}>
				Unlock with this device's PIN, fingerprint or face
			</button>
		</div>
		{#if problem}
			<Notice tone="danger" role="alert"><p>{problem}</p></Notice>
		{/if}
		{#if added}
			<Notice tone="done" role="status"><p>Device added.</p></Notice>
		{/if}
	</section>

	<section class="card">
		<h2>Recovery codes</h2>
		<p class="muted">
			{data.unusedCodes} of {data.totalCodes} unused. They are the way back in if you forget your password.
		</p>
		{#if data.newCodes}
			<p>
				<strong>Your new codes. This is the only time they are shown.</strong> The old ones no longer
				work.
			</p>
			<RecoveryCodes codes={data.newCodes} />
			<RecoveryCodesDownload codes={data.newCodes} />
		{/if}
		<form method="POST" action="?/regenerate">
			<div class="actions">
				<button class="btn secondary" type="submit">Make new recovery codes</button>
			</div>
		</form>
	</section>

	<section class="card">
		<h2>Where you are signed in</h2>
		<p class="muted">
			Lost a phone, or used a shared one? End the other sessions. This device stays signed in.
		</p>
		{#if endedOthers !== null}
			<Notice tone="done" role="status">
				<p>
					{endedOthers === 0
						? 'No other device was signed in.'
						: 'Done. Every other device is signed out.'}
				</p>
			</Notice>
		{/if}
		<div class="actions">
			<form method="POST" action="?/signout" data-leaves="signout">
				<button class="btn secondary" type="submit">Sign out</button>
			</form>
			<form method="POST" action="?/signoutOthers">
				<button class="btn secondary" type="submit">Sign out every other device</button>
			</form>
			<form method="POST" action="?/signoutEverywhere" data-leaves="signout">
				<button class="btn danger" type="submit">Sign out everywhere, this device too</button>
			</form>
		</div>
	</section>

	<section class="card start-over" aria-labelledby="start-over-title">
		<h2 id="start-over-title">Start over</h2>
		<p class="muted">
			Deletes your pay, bills, balance, payday updates, loans, paid marks and reminders, then takes
			you back to setup. Your password, devices and recovery codes stay, and you stay signed in.
			<strong>There is no undo.</strong>
		</p>
		{#if !data.confirmed}
			<p class="muted">
				<ConfirmItIsYou box={data.confirmBox} trigger="link" modal={false} /> first.
			</p>
		{/if}
		<form method="POST" action="?/erase" data-leaves="erase">
			<label class="field">
				<span>Type DELETE to confirm</span>
				<input
					name="confirm"
					autocomplete="off"
					autocapitalize="characters"
					spellcheck="false"
					required
					aria-invalid={eraseField ? 'true' : undefined}
					aria-describedby={eraseProblem ? 'erase-problem' : undefined}
				/>
			</label>
			<div class="actions">
				<button class="btn danger" type="submit">Delete my budget and start over</button>
			</div>
		</form>
		{#if eraseProblem}
			<Notice tone="danger" role="alert" id="erase-problem"><p>{eraseProblem}</p></Notice>
		{/if}
	</section>
	<Modal
		id="change-email"
		title={data.email ? 'Change your email' : 'Add your email'}
		open={changingEmail}
		closeHref={self}
		onclose={closeEmail}
	>
		<p class="muted">
			You type your email and your password to sign in. Payday never sends email to it. It only
			tells Payday which account is yours.
		</p>
		<form method="POST" action="?/setEmail" class="email-form">
			<label class="field">
				<span>{data.email ? 'New email' : 'Email'}</span>
				<input
					name="email"
					type="email"
					inputmode="email"
					autocomplete="email"
					spellcheck="false"
					autocapitalize="off"
					required
					value={typedEmail}
					aria-invalid={emailProblem && emailField === 'email' ? 'true' : undefined}
					aria-describedby={emailProblem ? 'email-problem' : undefined}
				/>
			</label>
			{#if !data.confirmed}
				<label class="field">
					<span>Your password, to confirm it is you</span>
					<input
						name="password"
						type="password"
						autocomplete="current-password"
						spellcheck="false"
						autocapitalize="off"
						aria-invalid={emailProblem && emailField === 'password' ? 'true' : undefined}
						aria-describedby={emailProblem ? 'email-problem' : undefined}
					/>
				</label>
			{/if}
			<div class="actions">
				<button class="btn" type="submit">{data.email ? 'Change email' : 'Save email'}</button>
			</div>
		</form>
		{#if emailProblem}
			<Notice tone="danger" role="alert" id="email-problem"><p>{emailProblem}</p></Notice>
		{/if}
	</Modal>
	<!-- The box itself, drawn once: outside any <p>, which cannot hold it, and still here once confirmed. -->
	<ConfirmItIsYou box={data.confirmBox} trigger="none" confirmed={data.confirmed} />
</main>

<style>
	/* Each section is a card: heading, text and actions sit --space-3 apart. */
	.card {
		margin: 0 0 var(--space-4);
	}

	.card :global(h2) {
		margin: 0 0 var(--space-3);
	}

	.card > p {
		margin: 0 0 var(--space-3);
	}

	.card .actions {
		margin-top: var(--space-3);
	}

	/* The "How you sign in" heading, and the pencil at its right. */
	.card-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		margin: 0 0 var(--space-3);
	}

	.card-head :global(h2) {
		margin: 0;
	}

	.email-form > .field {
		margin: 0 0 var(--space-3);
	}

	.card form:not(.field-row) > .field {
		margin: 0 0 var(--space-3);
	}

	.passkeys {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.passkey + .passkey {
		margin-top: var(--space-4);
		padding-top: var(--space-4);
		border-top: 1px solid var(--color-border);
	}

	.passkey :global(p) {
		margin: var(--space-3) 0;
	}

	a:not(.btn) {
		color: var(--color-accent);
	}

	/* The one card that cannot be undone is set apart, with its word as well as its colour. */
	.start-over {
		margin-top: var(--space-8);
		border-color: var(--color-warn);
	}
</style>
