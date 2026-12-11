<script lang="ts">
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
	import { expenseTap, type ExpenseBoxComponent } from '#lib/expenses/expenseTap.ts';
	import { adopt, readQueue, unqueue, type Queued } from '#lib/offline/store.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	// A visitor who is not signed in gets the public home page (data.landing), which has no home data.
	const home = $derived(data.landing ? null : data.home);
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

	/** "Change this expense", over the page: loaded on the first tap on an expense. */
	let ExpenseBox = $state<ExpenseBoxComponent>();
	const openExpense = expenseTap((box) => (ExpenseBox = box));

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
		/** Saved: the page loads again, and Add stays off until it has, so nothing is sent twice. */
		let leaving = false;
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
			if (added === 'kept') {
				kept = true;
				// Saved loads the home screen again, which closes the box; kept stays here.
				adding.close();
			} else if (added === 'kept-signed-out') location.assign(resolve('/signin'));
			else if (added === 'saved') leaving = true;
		} finally {
			if (!leaving) busy = false;
		}
	}

	/*
	 * The boxes over the home screen, "Paid early", "Add an expense" and "Update my balance", all one
	 * way. Each is open when the page was asked for it (`?pay=<payment>`, `?add`, `?balance`: its
	 * button without a script, or a reload), when a save in it was refused, or when its button opened
	 * it with a script, adding a history entry so the back button closes it. Its `key` is what it is
	 * open for: the payment for "Paid early", empty for the others, and undefined while it is shut.
	 * Each one's code loads the first time it is needed, so none is in the first JavaScript.
	 */
	function lazyBox<T>(
		name: 'pay' | 'add' | 'balance',
		load: () => Promise<{ default: T }>,
		loaded: () => T | null | undefined,
		refused: () => string | undefined
	) {
		let dismissed = $state(false);
		let fetched = $state<T | null>(null);
		let fetching: Promise<unknown> | null = null;
		const href = (key: string) => `${resolve('/')}?${name}=${encodeURIComponent(key)}`;
		const fetch = () => (fetching ??= load().then((m) => (fetched = m.default)));
		return {
			get Box() {
				return loaded() ?? fetched;
			},
			get key(): string | undefined {
				if (page.state.box === name) return page.state.key ?? '';
				return dismissed ? undefined : (page.url.searchParams.get(name) ?? refused());
			},
			near: () => void fetch().catch(() => {}),
			async show(event: SubmitEvent, key = '') {
				event.preventDefault();
				try {
					await fetch();
				} catch {
					// The code would not load (an update replaced it): the page again with the box open.
					location.assign(href(key));
					return;
				}
				// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve()d, then adds the box's name
				pushState(href(key), { box: name, key });
			},
			close() {
				if (page.state.box === name) {
					history.back();
				} else {
					dismissed = true;
					replaceState(resolve('/'), {});
				}
			}
		};
	}
	const paying = lazyBox(
		'pay',
		() => import('#lib/ui/PayEarlyBox.svelte'),
		() => (data.landing ? null : data.PayBox),
		() => {
			const typed = form?.paid?.typed;
			return typed ? `${typed.itemId}~${typed.originalDate}` : undefined;
		}
	);
	const adding = lazyBox(
		'add',
		() => import('#lib/home/AddExpenseBox.svelte'),
		() => (data.landing ? null : data.AddBox),
		() => (form?.expense ? '' : undefined)
	);
	const balancing = lazyBox(
		'balance',
		() => import('#lib/home/BalanceBox.svelte'),
		() => (data.landing ? null : data.BalanceBox),
		() => (form?.balance ? '' : undefined)
	);

	function removeKept(id: string) {
		unqueue(id);
		refreshQueue();
	}
</script>

<svelte:head>
	{#if !data.landing}<title>Payday</title>{/if}
</svelte:head>

<!-- A button, as it opens a box; without a script, the page again with the box open. -->
{#snippet balanceTrigger(kind: 'pencil' | 'button' | 'add')}
	<form method="GET" action={resolve('/')} onsubmit={balancing.show}>
		<input type="hidden" name="balance" value="" />
		{#if kind === 'pencil'}
			<button
				class="icon-btn"
				type="submit"
				aria-label="Update my balance"
				aria-haspopup="dialog"
				aria-controls="update-balance"
				onpointerenter={balancing.near}
			>
				<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
					<path d="M4 20h4L19 9l-4-4L4 16z" />
					<path d="M13.5 6.5l4 4" />
				</svg>
			</button>
		{:else}
			<button
				class="btn small"
				type="submit"
				aria-haspopup="dialog"
				aria-controls="update-balance"
				onpointerenter={balancing.near}
				>{kind === 'add' ? 'Add your balance' : 'Update my balance'}</button
			>
		{/if}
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
				onpay={paying.show}
				onpaynear={paying.near}
				onexpense={openExpense}
			>
				{#snippet quickAdd()}
					<!-- A button, as it opens a box; without a script, the page again with the box open. -->
					<form
						class="actions add-expense"
						method="GET"
						action={resolve('/')}
						onsubmit={adding.show}
					>
						<input type="hidden" name="add" value="" />
						<button
							class="btn"
							type="submit"
							aria-haspopup="dialog"
							aria-controls="add-expense-box"
							onpointerenter={adding.near}>Add an expense</button
						>
					</form>
					{#if adding.Box}
						{@const AddBox = adding.Box}
						<AddBox
							open={adding.key !== undefined}
							closeHref={resolve('/')}
							onclose={adding.close}
							today={home.today}
							values={expenseValues}
							problems={expenseProblems}
							onsubmit={addExpense}
							{busy}
							tags={home.tagNames}
							startTags={home.startTags}
						/>
					{/if}
					{#if kept}
						<Notice tone="done" role="status" testid="kept-on-phone">
							<p>
								No signal, so it is kept on this phone. It goes to Payday when you are back online.
							</p>
						</Notice>
					{/if}
				{/snippet}
				{#snippet numberTool()}{@render balanceTrigger('pencil')}{/snippet}
				{#snippet balanceButton()}{@render balanceTrigger('button')}{/snippet}
			</HomeNumber>
			{#if paying.Box}
				{@const PayBox = paying.Box}
				<PayBox
					items={(shown?.view ?? home).reserved}
					paying={paying.key}
					closeHref={resolve('/')}
					markProblem={form?.paid?.problem}
					markTyped={form?.paid?.typed}
					onclose={paying.close}
				/>
			{/if}
		{:else if home.state === 'no-balance'}
			<p class="eyebrow">Safe to spend</p>
			<Notice tone="caution" title="Your balance is missing">
				<p>Add what is in your account to see your number.</p>
				{#snippet detail()}{@render balanceTrigger('add')}{/snippet}
			</Notice>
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

		{#if balancing.Box}
			{@const BalanceBox = balancing.Box}
			<BalanceBox
				open={balancing.key !== undefined}
				closeHref={resolve('/')}
				onclose={balancing.close}
				today={home.today}
				values={form?.balance?.values}
				problems={form?.balance?.problems}
			/>
		{/if}

		{#if ExpenseBox}
			<ExpenseBox expense={page.state.expense} onclose={() => history.back()} />
		{/if}

		<p class="footer-links"><a href={resolve('/settings')}>Settings</a></p>
	</main>
{/if}

<style>
	.add-expense {
		margin: var(--space-5) 0;
	}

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
