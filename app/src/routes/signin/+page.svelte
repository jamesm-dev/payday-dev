<script lang="ts">
	import '#lib/styles/controls.css';
	import Notice from '#lib/ui/Notice.svelte';
	import { onMount, untrack } from 'svelte';
	import { applyAction, enhance } from '$app/forms';
	import RecoveryCodes from '#lib/auth/RecoveryCodes.svelte';
	import RecoveryCodesDownload from '#lib/auth/RecoveryCodesDownload.svelte';
	import BrandMark from '#lib/brand/BrandMark.svelte';
	import { createPasskey, PasskeyError, signInWithPasskey } from '#lib/auth/passkey-client.ts';
	import { resolve } from '$app/paths';
	import { publicUrl } from '#lib/site.ts';
	import TypedTagline from './TypedTagline.svelte';
	import Unsent from '#lib/offline/Unsent.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	// The sign-in page may be listed by search engines (the owner's decision, 2026-11-15).
	const title = 'Sign in · Payday';
	const description =
		'Sign in to Payday to see how much money you can spend until your next payday.';
	const url = publicUrl('/signin');

	let busy = $state(false);
	// Which of the forms is waiting for the server.
	type Pending = 'email' | 'password' | 'recovery' | 'signup' | 'forget';
	let pending = $state<Pending | null>(null);
	/**
	 * Posts without a page load. A failure updates `form` and keeps what was typed. Signed in, the
	 * owner goes on with a full load that REPLACES this page in the history, so Back never returns to
	 * the sign-in form (and the new session is read fresh by every page).
	 */
	type ActionResult = Parameters<typeof applyAction>[0];
	const submitting = (which: Pending) => () => {
		pending = which;
		return async ({
			result,
			update
		}: {
			result: ActionResult;
			update: (options?: { reset?: boolean }) => Promise<void>;
		}) => {
			if (result.type === 'redirect' && result.location) {
				goOn(result.location);
				return;
			}
			// The email step and the pencil only answer with what to show next: nothing on the server changed,
			// so there is nothing to load again.
			if (result.type === 'success') await applyAction(result);
			else await update({ reset: false });
			pending = null;
		};
	};
	let problem = $state('');
	let nickname = $state('');
	// Set right after the first registration, and shown exactly once.
	let enhancedCodes = $state<string[] | null>(null);
	// Without JavaScript the codes come back with the page instead.
	const recoveryCodes = $derived(
		enhancedCodes ?? (form && 'recoveryCodes' in form ? form.recoveryCodes : null)
	);
	// After the codes: the offer to add this device's PIN, fingerprint or face.
	let offering = $state(false);

	// Once the owner starts a new attempt (a passkey try, or editing a field), the result of the last
	// full-page post is dismissed and never shown again, even if a later error clears.
	// Raw, not a deep $state: a proxy of `form` would never be the same object as `form` itself.
	let dismissed = $state.raw<object | null>(null);
	const current = $derived(form && form !== dismissed ? form : null);
	const dismiss = () => {
		dismissed = form;
		editedKey = errorKey;
	};

	const formMessage = (which: 'email' | 'signup' | 'register' | 'password' | 'recovery') =>
		current && 'which' in current && current.which === which && 'message' in current
			? current.message
			: '';

	// The error of the default state shows where the tagline is. A new `form` (or passkey problem)
	// is a new error, even with the same words, so each gets its own key and animates again.
	const formKeys = new WeakMap<object, number>();
	let nextFormKey = 0;
	let problemKey = $state(0);
	const errorKey = $derived.by(() => {
		if (form && !formKeys.has(form)) formKeys.set(form, ++nextFormKey);
		return `${form ? formKeys.get(form) : 0}-${problemKey}`;
	});
	const errorMessage = $derived(
		problem ||
			formMessage('email') ||
			formMessage('signup') ||
			formMessage('register') ||
			formMessage('password') ||
			formMessage('recovery') ||
			null
	);
	type Field = 'setupCode' | 'email' | 'password' | 'code';
	// Where the visitor is (ADR-0030). It follows the last answer of the server, so it survives the owner
	// editing a field (which only dismisses the error), and without JavaScript it is the page that came
	// back. With no answer yet: a device that remembers an email opens at its password.
	type Step = 'email' | 'password' | 'new';
	const answeredStep = $derived.by((): Step | null => {
		if (!form || !('which' in form)) return null;
		const hasEmail = 'email' in form && Boolean(form.email);
		switch (form.which) {
			case 'forget':
			case 'email':
				return ('step' in form && form.step) || 'email';
			case 'password':
			case 'recovery':
				return hasEmail ? 'password' : 'email';
			case 'signup':
				// Taken: the account exists after all, so go on to its password. Full: say so at the email step.
				if ('reason' in form && form.reason === 'taken') return 'password';
				if ('reason' in form && form.reason === 'full') return 'email';
				return 'new';
			case 'register':
				return 'new';
		}
		return null;
	});
	// While SvelteKit applies an answer, `form` is briefly empty. Going back to the first step for that
	// instant would rebuild the form under the person's hands and drop what they typed, so the last
	// answered step is kept until the next answer.
	let lastStep = $state<Step | null>(null);
	$effect.pre(() => {
		if (answeredStep) lastStep = answeredStep;
	});
	const step = $derived<Step>(answeredStep ?? lastStep ?? (data.remembered ? 'password' : 'email'));
	// The one input an error belongs to is marked invalid until the owner edits it.
	const errorField = $derived<Field | 'none'>(
		problem ? 'none' : (current && 'field' in current && current.field) || 'none'
	);
	let editedKey = $state('');
	const invalid = (field: Field) =>
		errorMessage !== null && errorField === field && editedKey !== errorKey ? 'true' : undefined;
	const describedBy = (field: Field) => (invalid(field) ? 'signin-error' : undefined);
	// What was typed in the email box, sent back by a failed post so the page without JavaScript keeps it.
	const typedEmail = $derived(form && 'email' in form && form.email ? String(form.email) : '');
	// The email the password and new-password steps are for: what the server answered, else what this device remembers.
	// The email box of the email step, so the pencil can put the cursor in it.
	let emailBox = $state<HTMLInputElement | null>(null);
	$effect(() => {
		if (changing && emailBox) emailBox.focus();
	});
	let lastEmail = $state('');
	$effect.pre(() => {
		if (typedEmail) lastEmail = typedEmail;
	});
	const email = $derived(typedEmail || lastEmail || data.remembered || '');
	// Just sent back from the pencil: the email stays in the box, unlocked, and takes the cursor.
	const changing = $derived(Boolean(form && 'which' in form && form.which === 'forget'));
	// Where a failed post sent the owner on to survives the reload that action URLs cause.
	const next = $derived((form && 'next' in form && form.next) || data.next);
	/*
	 * Opened by a failed recovery post (rendered open by the server, so this works without JavaScript).
	 * Otherwise it is the owner's to open and close: bind:open follows each toggle, so a re-render (the
	 * Sign in button going busy, a field's error mark clearing) never reopens a panel they closed. Only a
	 * new recovery result opens it again; nothing here ever closes it.
	 */
	const isRecoveryResult = (result: typeof form) =>
		Boolean(result && 'which' in result && result.which === 'recovery');
	let recoveryOpen = $state(untrack(() => isRecoveryResult(form)));
	$effect(() => {
		if (isRecoveryResult(form)) recoveryOpen = true;
	});

	// Replaces this page in the history, like a form sign-in: Back never returns to the sign-in form.
	/**
	 * Goes on with a full load that replaces this page in the history. Only ever within this app: the
	 * address comes from our own actions (through safeNext), but anything else — another origin, a
	 * javascript: URL — goes to the start instead.
	 */
	function goOn(location: string) {
		const to = new URL(location, window.location.href);
		window.location.replace(to.origin === window.location.origin ? to.href : '/');
	}
	const finish = () => goOn(next);
	// A plain link, not a form: the CSP's form-action 'self' blocks a form that redirects to Google.
	const googleHref = () => resolve('/signin/google') + '?next=' + encodeURIComponent(next);

	// Back after signing in can restore this page from the back-forward cache; ask the server again,
	// which sends a signed-in owner on.
	onMount(() => {
		const reload = (event: PageTransitionEvent) => {
			// replace(), not reload(): reload would re-POST a failed password or recovery form.
			if (event.persisted) location.replace(location.href);
		};
		window.addEventListener('pageshow', reload);
		return () => window.removeEventListener('pageshow', reload);
	});

	async function run(action: () => Promise<void>) {
		busy = true;
		problem = '';
		dismiss();
		try {
			await action();
		} catch (error) {
			problem = error instanceof PasskeyError ? error.message : 'Something went wrong.';
			problemKey++;
		} finally {
			busy = false;
		}
	}

	const addDevice = () =>
		run(async () => {
			try {
				await createPasskey(nickname);
			} catch (error) {
				if (error instanceof PasskeyError && error.needsStepUp) {
					throw new PasskeyError(
						'It has been a while since you signed in. Add this device later, in Security settings.'
					);
				}
				throw error;
			}
			// A full load, so the first thing the browser shows is the page the session allows.
			finish();
		});

	const signIn = () =>
		run(async () => {
			await signInWithPasskey();
			finish();
		});
</script>

<svelte:head>
	<title>{title}</title>
	<meta name="description" content={description} />
	<link rel="canonical" href={url} />
	<meta property="og:title" content={title} />
	<meta property="og:description" content={description} />
	<meta property="og:type" content="website" />
	<meta property="og:url" content={url} />
	<meta property="og:image" content={publicUrl('/icon-512.png')} />
</svelte:head>

{#snippet lockedEmail()}
	<!--
		The email, locked: read-only (so it is still sent, and a password manager still sees the username)
		with a pencil inside it. The pencil is a real submit button for its own small form (signin-forget,
		below), attached with the form attribute, so it works without JavaScript. It must NOT belong to the
		password or new-password form: Enter in a password box presses that form's FIRST submit button.
	-->
	<div class="field">
		<label for="signin-email">Email</label>
		<div class="locked">
			<input
				id="signin-email"
				name="email"
				type="email"
				autocomplete="username"
				aria-describedby={describedBy('email')}
				aria-invalid={invalid('email')}
				value={email}
				readonly
			/>
			<button
				class="change"
				type="submit"
				form="signin-forget"
				aria-label="Change email"
				disabled={pending !== null}
			>
				<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
					<path d="M4 20h4L19 9l-4-4L4 16z" />
					<path d="M13.5 6.5l4 4" />
				</svg>
			</button>
		</div>
	</div>
{/snippet}

<main class="page signin">
	{#if recoveryCodes && offering}
		<h1>Unlock faster on this device?</h1>
		<p>
			You can also open Payday with this device's PIN, fingerprint or face (a passkey), instead of
			typing your password. You can add or remove devices later in Security settings.
		</p>
		<label class="field">
			<span>Name this device (optional)</span>
			<input bind:value={nickname} maxlength="40" placeholder="iPhone" autocomplete="off" />
		</label>
		<button class="btn wide" type="button" onclick={addDevice} disabled={busy}>
			Also unlock with this device's PIN, fingerprint or face
		</button>
		{#if problem}
			<Notice tone="danger" role="alert"><p>{problem}</p></Notice>
		{/if}
		<p>
			<button class="btn secondary wide" type="button" onclick={finish} disabled={busy}>
				Not now
			</button>
		</p>
	{:else if recoveryCodes}
		<h1>Save your recovery codes</h1>
		<p>
			If you forget your password, these codes are the only way back in. Payday cannot reset a
			password by email. Each code works once.
		</p>
		<p>
			<strong>This is the only time they are shown.</strong> Write them down or store them somewhere safe.
		</p>
		<RecoveryCodes codes={recoveryCodes} />
		<!-- A link to where the account goes next, so it works without JavaScript too. With JavaScript it opens the device offer first. -->
		<!-- eslint-disable svelte/no-navigation-without-resolve -- next went through safeNext on the server -->
		<a
			class="btn wide"
			href={next}
			data-sveltekit-reload
			onclick={(event) => {
				event.preventDefault();
				offering = true;
			}}
		>
			I've saved these
		</a>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
		<RecoveryCodesDownload codes={recoveryCodes} />
	{:else}
		<h1 class="brand"><BrandMark /> Payday</h1>
		<TypedTagline
			tagline="Know what's safe to spend until payday."
			message={errorMessage}
			key={errorKey}
		/>
		<Unsent />

		{#if step === 'email'}
			<p>
				{#if data.registrationOpen}
					Enter your email to start. You do this once: after this, this first account is yours.
				{:else}
					Enter your email to sign in or to create a free account.
				{/if}
			</p>
			<form method="POST" action="?/email" use:enhance={submitting('email')}>
				<input type="hidden" name="next" value={next} />
				<label class="field">
					<span>Email</span>
					<!-- svelte-ignore a11y_autofocus -->
					<input
						name="email"
						type="email"
						inputmode="email"
						autocomplete="username"
						aria-describedby={describedBy('email')}
						aria-invalid={invalid('email')}
						oninput={dismiss}
						bind:this={emailBox}
						defaultValue={typedEmail}
						spellcheck="false"
						autocapitalize="off"
						autofocus={changing || undefined}
						required
					/>
				</label>
				<button class="btn wide" type="submit" disabled={pending !== null}>
					{pending === 'email' ? 'Checking…' : 'Continue'}
				</button>
			</form>
		{:else if step === 'password'}
			<form method="POST" action="?/password" use:enhance={submitting('password')}>
				<input type="hidden" name="next" value={next} />
				{@render lockedEmail()}
				<label class="field">
					<span>Password</span>
					<input
						name="password"
						type="password"
						autocomplete="current-password"
						aria-describedby={describedBy('password')}
						aria-invalid={invalid('password')}
						oninput={dismiss}
						spellcheck="false"
						autocapitalize="off"
						required
					/>
				</label>
				<button class="btn wide" type="submit" disabled={pending !== null}>
					{pending === 'password' ? 'Signing in…' : 'Sign in'}
				</button>
			</form>
		{:else}
			<p>
				{#if data.registrationOpen}
					Choose the password that unlocks Payday. You do this once: after this, this first account
					is yours.
				{:else}
					There is no account with this email yet. Choose a password to make a free one. Payday does
					not check or email this address.
				{/if}
			</p>
			<form
				method="POST"
				action={data.registrationOpen ? '?/register' : '?/signup'}
				use:enhance={() => {
					pending = 'signup';
					return async ({ result, update }) => {
						pending = null;
						const codes =
							result.type === 'success' ? (result.data as { recoveryCodes?: string[] }) : null;
						if (codes?.recoveryCodes) enhancedCodes = codes.recoveryCodes;
						// The pencil answers with what to show next only: nothing to load again.
						else if (result.type === 'success') await applyAction(result);
						else await update({ reset: false });
					};
				}}
			>
				<input type="hidden" name="next" value={next} />
				{@render lockedEmail()}
				{#if data.registrationOpen}
					<p class="muted hint-line" id="register-email-hint">
						You sign in with it. Payday sends nothing to it.
					</p>
					{#if data.needsSetupCode}
						<label class="field">
							<span>Setup code</span>
							<input
								name="setupCode"
								type="password"
								aria-describedby={describedBy('setupCode')}
								aria-invalid={invalid('setupCode')}
								oninput={dismiss}
								autocomplete="off"
								spellcheck="false"
								autocapitalize="off"
							/>
						</label>
					{/if}
				{/if}
				<label class="field">
					<span>New password</span>
					<input
						name="password"
						type="password"
						autocomplete="new-password"
						aria-describedby={['new-password-hint', describedBy('password')]
							.filter(Boolean)
							.join(' ')}
						aria-invalid={invalid('password')}
						oninput={dismiss}
						spellcheck="false"
						autocapitalize="off"
						required
					/>
				</label>
				<p class="muted hint-line" id="new-password-hint">
					At least 12 characters. A few words in a row work well.
				</p>
				<label class="field">
					<span>Type it again</span>
					<input
						name="again"
						type="password"
						autocomplete="new-password"
						aria-describedby={describedBy('password')}
						aria-invalid={invalid('password')}
						oninput={dismiss}
						spellcheck="false"
						autocapitalize="off"
						required
					/>
				</label>
				<button class="btn wide" type="submit" disabled={pending !== null}>
					{#if data.registrationOpen}
						Create your password
					{:else}
						{pending === 'signup' ? 'Creating…' : 'Create a free account'}
					{/if}
				</button>
			</form>
		{/if}

		{#if step !== 'email'}
			<!-- The pencil's form: outside the password forms, so Enter there never presses it. -->
			<form id="signin-forget" method="POST" action="?/forget" use:enhance={submitting('forget')}>
				<input type="hidden" name="next" value={next} />
				<input type="hidden" name="email" value={email} />
			</form>
		{/if}

		{#if step !== 'new'}
			{#if data.hasPasskey}
				<p class="muted or">or</p>
				<button class="btn secondary wide" type="button" onclick={signIn} disabled={busy}>
					Use this device's PIN, fingerprint or face
				</button>
			{/if}

			{#if data.google}
				<p class="muted or">or</p>
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- googleHref() resolves it, then adds ?next= -->
				<a class="btn secondary wide" href={googleHref()} data-sveltekit-reload>
					Continue with Google
				</a>
			{/if}
		{/if}

		{#if step === 'password'}
			<details class="recovery" bind:open={recoveryOpen}>
				<summary>Forgot your password? Use a recovery code</summary>
				<form method="POST" action="?/recovery" use:enhance={submitting('recovery')}>
					<input type="hidden" name="next" value={next} />
					<input type="hidden" name="email" value={email} />
					<label class="field">
						<span>Recovery code</span>
						<input
							name="code"
							aria-describedby={describedBy('code')}
							aria-invalid={invalid('code')}
							oninput={dismiss}
							required
							autocomplete="off"
							autocapitalize="characters"
							spellcheck="false"
							placeholder="XXXX-XXXX-XXXX-XXXX"
						/>
					</label>
					<button class="btn secondary wide" type="submit" disabled={pending !== null}>
						{pending === 'recovery' ? 'Checking…' : 'Sign in with recovery code'}
					</button>
				</form>
			</details>
		{/if}
	{/if}
	<p class="legal">
		<a href={resolve('/privacy')}>Privacy notice</a> · <a href={resolve('/terms')}>Terms of use</a>
	</p>
</main>

<style>
	/* The sign-in column: narrow and centred; on a wide screen, centred in the viewport too. */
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

	/* The word, then the mark on its right, centred. The mark is decorative (aria-hidden). */
	.brand {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-2);
		margin: 0;
		font-size: var(--text-brand);
		font-weight: 700;
		line-height: var(--leading-tight);
		text-align: center;
	}

	.brand :global(svg) {
		width: 0.85em;
		height: 0.85em;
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

	.recovery {
		margin-top: var(--space-6);
	}

	summary {
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: var(--control-height-sm);
		color: var(--color-text-muted);
		text-align: center;
		cursor: pointer;
	}

	summary:hover {
		color: var(--color-text);
	}

	/* The locked email: the pencil sits inside the box, on its right, as big as a tap needs. */
	.locked {
		position: relative;
	}

	.locked input {
		padding-right: var(--control-height);
		background: var(--color-surface-2);
		text-overflow: ellipsis;
	}

	.change {
		position: absolute;
		top: 0;
		right: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		width: var(--control-height);
		height: 100%;
		min-height: var(--control-height-sm);
		padding: 0;
		border: 0;
		border-radius: var(--radius-2);
		background: transparent;
		color: var(--color-text-muted);
		cursor: pointer;
	}

	.change:hover:not(:disabled) {
		color: var(--color-text);
	}

	.change:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
	}

	.change:disabled {
		opacity: 0.6;
		cursor: default;
	}

	.change svg {
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.hint-line {
		margin: calc(-1 * var(--space-2)) 0 var(--space-4);
	}

	/* A hairline with "or" centred on it. */
	.or {
		display: flex;
		align-items: center;
		gap: var(--space-4);
		margin: var(--space-6) 0;
	}

	.or::before,
	.or::after {
		content: '';
		flex: 1;
		height: 1px;
		background: var(--color-border);
	}
</style>
