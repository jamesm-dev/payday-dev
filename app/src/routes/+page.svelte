<script lang="ts">
	import LazyDateField from '#lib/ui/LazyDateField.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import '#lib/styles/controls.css';
	// The Paid early box loads only when needed; its look comes with the page, for the box the
	// server draws without a script.
	import '#lib/styles/modal.css';
	import { onMount, untrack } from 'svelte';
	import { beforeNavigate, invalidateAll, pushState, replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import HomeNumber from '#lib/home/HomeNumber.svelte';
	import QuickAdd from '#lib/home/QuickAdd.svelte';
	import { adopt, readQueue, unqueue, type Queued } from '#lib/offline/store.ts';
	import type { PageProps } from './$types';
	type PayBoxType = typeof import('#lib/ui/PayEarlyBox.svelte').default;

	let { data, form }: PageProps = $props();
	// A visitor who is not signed in gets the public home page (data.landing), which has no home data.
	const home = $derived(data.landing ? null : data.home);
	const problems = $derived(form?.balance?.problems ?? {});
	const expenseProblems = $derived(form?.expense?.problems ?? {});
	const expenseValues = $derived(form?.expense?.values);

	// ---- Works without signal (ADR-0029) ----

	/** This person's expenses kept on the phone, not yet in the site's data. Empty until mounted. */
	let queue = $state<Queued[]>([]);
	/** Set when the last expense was kept on the phone instead of saved. */
	let kept = $state(false);
	let busy = $state(false);
	/** The offline work, loaded when first needed: none of it is in the first JavaScript. */
	let offline = $state<typeof import('#lib/offline/home.ts') | null>(null);
	/** The offline code would not load: a new version replaced it (the page is older). */
	let codeGone = $state(false);
	async function loadOffline() {
		try {
			return (offline ??= await import('#lib/offline/home.ts'));
		} catch (error) {
			codeGone = true;
			// Online, a reload brings the new version (once a minute at most, so it cannot loop).
			if (navigator.onLine !== false && reloadOnce()) location.reload();
			throw error;
		}
	}
	function reloadOnce(): boolean {
		try {
			const last = Number(sessionStorage.getItem('payday-reloaded-for-code') ?? 0);
			if (Date.now() - last < 60_000) return false;
			sessionStorage.setItem('payday-reloaded-for-code', String(Date.now()));
			return true;
		} catch {
			return false;
		}
	}

	/**
	 * When the data now shown was asked for, by this phone's clock: the page's own load at first,
	 * then each navigation and refresh. An expense saved before then is in that data.
	 */
	let askedAt =
		typeof performance === 'undefined'
			? 0
			: // Safari before 16 has no timeOrigin: the same moment, worked out.
				(performance.timeOrigin ?? Date.now() - performance.now());
	// Only navigations that fetch fresh data: a tap on Home while on Home, or a link preloaded
	// earlier, may bring data asked for before an expense was saved.
	beforeNavigate(({ type }) => {
		if (type === 'goto' || type === 'form') askedAt = Date.now();
	});

	/** Whose the copy is: the layout's tag for this person, never their account number. */
	const owner = $derived(data.landing ? null : data.ownerTag);

	// Every time the site sends data: keep the copy, drop what it already holds, and anything of
	// another person's. Before the sending below, which must not send what this drops.
	$effect(() => {
		if (data.landing || !owner) return;
		const mine = adopt(owner, data.home.state === 'ready' ? data.home : null, data.facts, askedAt);
		queue = mine;
		// Untracked: this runs for new data only, never because the queue or the code it loads changed.
		if (mine.length > 0) untrack(() => void loadOffline().catch(() => {}));
	});

	const refreshQueue = () => {
		if (owner) queue = readQueue(owner);
	};

	/** Sends what waits on the phone, then shows the site's own number. */
	async function sendWaiting() {
		if (!owner || !readQueue(owner).some((q) => q.state === 'waiting')) return;
		let sendQueue;
		try {
			({ sendQueue } = await loadOffline());
		} catch {
			return;
		}
		if ((await sendQueue(owner, refreshQueue)) > 0) {
			askedAt = Date.now();
			await invalidateAll();
		}
	}

	onMount(() => {
		if (data.landing) return;
		void sendWaiting();
		// The signal coming back, and the app coming back to the front (an installed iPhone app
		// resumes without an "online" event).
		const visible = () => {
			if (document.visibilityState === 'visible') void sendWaiting();
		};
		addEventListener('online', sendWaiting);
		addEventListener('pageshow', sendWaiting);
		document.addEventListener('visibilitychange', visible);
		return () => {
			removeEventListener('online', sendWaiting);
			removeEventListener('pageshow', sendWaiting);
			document.removeEventListener('visibilitychange', visible);
		};
	});

	/** The number and lists as the site sent them, less what is kept on the phone. */
	const shown = $derived(
		!data.landing && data.home.state === 'ready' && data.facts && offline && queue.length > 0
			? offline.withQueued(data.home, data.facts, queue)
			: null
	);

	/**
	 * The quick-add form, with script: sent with an id made here, and kept on the phone when it
	 * cannot be saved (`#lib/offline/home.ts`). Without script it posts the old way.
	 */
	async function addExpense(event: SubmitEvent & { currentTarget: EventTarget & HTMLFormElement }) {
		if (data.landing || !data.facts || !owner) return;
		event.preventDefault();
		const element = event.currentTarget;
		if (busy) return;
		busy = true;
		kept = false;
		try {
			let addFromForm;
			try {
				({ addFromForm } = await loadOffline());
			} catch {
				// A newer version replaced the code: the page says to reload. Nothing is posted, so
				// nothing can be saved twice.
				return;
			}
			const added = await addFromForm(element, owner, data.facts);
			refreshQueue();
			if (added === 'kept') kept = true;
			else if (added === 'kept-signed-out') location.assign(resolve('/signin'));
			else if (added === 'saved') void sendWaiting();
		} finally {
			busy = false;
		}
	}

	/*
	 * The "Paid early" box. It is open when the page was asked for it (`?pay=`: Paid early without a
	 * script, or a reload), when a payment in it was refused, or when Paid early opened it with a
	 * script, which adds a history entry so the back button closes it.
	 */
	let payDismissed = $state(false);
	const paying = $derived.by(() => {
		if (typeof page.state.paying === 'string') return page.state.paying;
		if (payDismissed) return undefined;
		const typed = form?.paid?.typed;
		return (
			page.url.searchParams.get('pay') ??
			(typed ? `${typed.itemId}~${typed.originalDate}` : undefined)
		);
	});
	/** The box's code, fetched on the way to the first Paid early (not in the first JavaScript). */
	let fetchedBox = $state<PayBoxType | null>(null);
	const PayBox = $derived(data.PayBox ?? fetchedBox);
	let fetching: Promise<PayBoxType> | null = null;
	function fetchBox() {
		fetching ??= import('#lib/ui/PayEarlyBox.svelte').then((m) => (fetchedBox = m.default));
		return fetching;
	}
	async function openPay(event: SubmitEvent, key: string) {
		event.preventDefault();
		try {
			if (!PayBox) await fetchBox();
		} catch {
			// The code would not load (an update replaced it, or no signal): the plain link instead.
			location.assign(`${resolve('/')}?pay=${encodeURIComponent(key)}`);
			return;
		}
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve()d, then adds ?pay=
		pushState(`${resolve('/')}?pay=${encodeURIComponent(key)}`, { paying: key });
	}
	function closePay() {
		if (page.state.paying) {
			history.back();
		} else {
			payDismissed = true;
			replaceState(resolve('/'), {});
		}
	}

	function removeKept(id: string) {
		unqueue(id);
		refreshQueue();
	}
</script>

<svelte:head>
	{#if !data.landing}<title>Payday</title>{/if}
</svelte:head>

{#snippet updateBalance(today: string, open: boolean)}
	<!-- The closed panel carries no `open` binding: a bound value would be written back on hydration
	     and shut a panel the owner tapped open before the script arrived on a slow connection. -->
	{#if open || form?.balance}
		<details class="fold" id="update-balance" open>{@render balanceFields(today)}</details>
	{:else}
		<details class="fold" id="update-balance">{@render balanceFields(today)}</details>
	{/if}
{/snippet}

{#snippet balanceFields(today: string)}
	<summary>Update my balance</summary>
	<form method="POST" action="?/balance">
		<p class="muted">Look at your bank app and type in what it says today.</p>
		<div class="field-row">
			<div class="field">
				<label for="balance-amount">Balance in your account</label>
				<input
					id="balance-amount"
					name="amount"
					inputmode="decimal"
					autocomplete="off"
					defaultValue={form?.balance?.values.amount || ''}
					aria-invalid={problems.amount ? 'true' : undefined}
				/>
				{#if problems.amount}<p class="problem">{problems.amount}</p>{/if}
			</div>
			<LazyDateField
				id="balance-asOf"
				name="asOf"
				label="True on"
				value={form?.balance?.values.asOf || today}
				max={today}
				problem={problems.asOf}
			/>
			<button class="btn" type="submit">Save balance</button>
		</div>
	</form>
{/snippet}

{#if data.landing && data.Landing}
	<!-- Imported by +page.ts only for a visitor: none of it is in the home screen's bundle. -->
	<data.Landing />
{:else if home}
	<main class="page">
		<!-- Phones only: the sidebar has Settings from 48rem up. -->
		<div class="topbar">
			<a class="gear" href={resolve('/settings')} aria-label="Settings">
				<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">
					<circle cx="12" cy="12" r="3" />
					<path
						d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"
					/>
				</svg>
			</a>
		</div>
		<h1 class="visually-hidden">Payday</h1>
		{#if codeGone}
			<Notice tone="caution" title="Payday was just updated" testid="reload-needed">
				<p>Reload the page to log an expense or see the ones kept on this phone.</p>
				{#snippet detail()}
					<button class="btn small" type="button" onclick={() => location.reload()}>Reload</button>
				{/snippet}
			</Notice>
		{/if}
		{#if home.state === 'ready'}
			{#if home.checkIn.nudge === 'resume'}
				<a class="prompt" href={resolve('/checkin')} data-testid="checkin-prompt">
					<strong>Your payday update is not finished</strong>
					<span>Continue where you stopped.</span>
				</a>
			{:else if home.checkIn.nudge === 'payday'}
				<a class="prompt" href={resolve('/checkin')} data-testid="checkin-prompt">
					<strong>It's payday: do your payday update</strong>
					<span>It takes about five minutes.</span>
				</a>
			{/if}
			<HomeNumber
				view={shown?.view ?? home}
				pending={shown?.pending}
				onremove={removeKept}
				marking
				markProblem={form?.paid?.problem}
				markTyped={form?.paid?.typed}
				onpay={openPay}
				onpaynear={() => void fetchBox().catch(() => {})}
			>
				{#snippet quickAdd()}
					<QuickAdd
						today={home.today}
						values={expenseValues}
						problems={expenseProblems}
						onsubmit={addExpense}
						{busy}
					/>
					{#if kept}
						<Notice tone="done" role="status" testid="kept-on-phone">
							<p>
								No signal, so it is kept on this phone. It goes to Payday when you are back online.
							</p>
						</Notice>
					{/if}
				{/snippet}
				{#snippet balanceForm()}{@render updateBalance(home.today, home.stale)}{/snippet}
			</HomeNumber>
			{#if PayBox}
				<PayBox
					items={(shown?.view ?? home).reserved}
					{paying}
					closeHref={resolve('/')}
					markProblem={form?.paid?.problem}
					markTyped={form?.paid?.typed}
					onclose={closePay}
				/>
			{/if}
		{:else if home.state === 'no-balance'}
			<p class="eyebrow">Safe to spend</p>
			<Notice tone="caution" title="Your balance is missing">
				<p>Add what is in your account to see your number.</p>
			</Notice>
			{@render updateBalance(home.today, true)}
		{:else}
			<p class="eyebrow">Safe to spend</p>
			<Notice tone="caution" title="Your pay is missing">
				<p>
					Add your pay to the schedule so the app knows when your next payday is. Then your number
					appears here.
				</p>
				{#snippet detail()}
					<a class="btn small" href={resolve('/schedule')}>Open the schedule</a>
				{/snippet}
			</Notice>
		{/if}

		<p class="footer-links"><a href={resolve('/settings')}>Settings</a></p>
	</main>
{/if}

<style>
	.footer-links {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2) var(--space-6);
		margin-top: var(--space-12);
		font-size: var(--text-sm);
	}

	.footer-links a {
		color: var(--color-text-muted);
	}

	.topbar {
		display: flex;
		justify-content: flex-end;
		margin-bottom: var(--space-2);
	}

	.gear {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: var(--control-height-sm);
		height: var(--control-height-sm);
		margin-right: calc(-1 * var(--space-3));
		border-radius: var(--radius-pill);
		color: var(--color-text-muted);
	}

	.gear:hover {
		color: var(--color-text);
	}

	.gear svg {
		fill: none;
		stroke: currentColor;
		stroke-width: 1.8;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	@media (min-width: 48rem) {
		.topbar {
			display: none;
		}
	}

	.prompt {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
		margin-bottom: var(--space-6);
		padding: var(--space-3) var(--space-4);
		border: 1px solid var(--color-accent);
		border-radius: var(--radius-2);
		background: var(--color-surface);
		color: var(--color-text);
		text-decoration: none;
	}

	.prompt span {
		font-size: var(--text-sm);
		color: var(--color-text-muted);
	}

	.visually-hidden {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}

	.page h1 {
		margin: 0;
	}
</style>
