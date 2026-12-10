<script lang="ts">
	import '#lib/styles/figure.css';
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import type { HomeView } from '#lib/server/money/home.ts';
	import type { PendingLine } from '#lib/offline/adjust.ts';
	import Notice from '#lib/ui/Notice.svelte';

	type Ready = Extract<HomeView, { state: 'ready' }>;
	let {
		view,
		numberTool,
		balanceButton,
		quickAdd,
		markProblem,
		markTyped,
		marking = false,
		pending = [],
		onremove,
		onpay,
		onpaynear,
		onexpense
	}: {
		view: Ready;
		/** Beside the number: the pencil that opens "Update my balance" (the home screen only). */
		numberTool?: Snippet;
		/** In the out-of-date warning: the button that opens "Update my balance". */
		balanceButton?: Snippet;
		quickAdd?: Snippet;
		markProblem?: string;
		/** What was typed in a refused "Paid early", so the field keeps it and the words sit beside it. */
		markTyped?: { itemId: string; originalDate: string; amount: string };
		/** On the home screen only: the Paid early help and forms. Other pages show the list plain. */
		marking?: boolean;
		/** Expenses kept on this phone that the site has not saved yet (ADR-0029), newest first. */
		pending?: PendingLine[];
		/** Removes a refused one from the phone. */
		onremove?: (id: string) => void;
		/** Paid early was tapped: open its box. Without it, the tap is a plain link to `?pay=`. */
		onpay?: (event: SubmitEvent, key: string) => void;
		/** A finger or a mouse is on its way to Paid early: a moment to fetch the box. */
		onpaynear?: () => void;
		/** An expense was tapped: open it in a box. Without it, the tap goes to its own page. */
		onexpense?: (event: MouseEvent & { currentTarget: EventTarget & HTMLAnchorElement }) => void;
	} = $props();

	type Reserved = Ready['reserved'][number];
	const keyOf = (r: { itemId?: string; originalDate?: string }) => `${r.itemId}~${r.originalDate}`;
	const payable = (r: Reserved) => marking && !!r.canMarkEarly && !!r.itemId;
	/** The refused "Paid early" has its own box (PayBox): its words sit there, not at the top. */
	const rowShowsProblem = $derived(
		!!markTyped && view.reserved.some((r) => payable(r) && keyOf(r) === keyOf(markTyped))
	);
	const spent = $derived(view.expenses.length > 0 || pending.length > 0);
</script>

<p class="eyebrow">Safe to spend until {view.until}</p>
<!-- The number is as big as fits on one line: the longer it is, the smaller (figure.css). -->
<div class="number">
	<p
		class="amount fit-figure"
		class:negative={view.negative}
		data-chars={Math.min(view.amount.length, 20)}
		data-testid="safe-to-spend"
	>
		{view.amount}
	</p>
	{#if numberTool}{@render numberTool()}{/if}
</div>

<!--
	The warnings, most useful first. An out-of-date balance comes before a shortfall: the shortfall is
	worked out from that balance, so it may not be real until the balance is updated. Each heading
	carries the key fact, and each warning offers the way to act on it.
-->
{#if view.stale}
	<Notice tone="caution" icon="clock" title="Your balance is out of date" testid="stale-warning">
		<p>
			{#if view.lastPayday}
				It is from <strong>{view.balanceDate}</strong>, before your last payday on
				<strong>{view.lastPayday}</strong>. Until you update it, this number may be wrong.
			{:else}
				It is from <strong>{view.balanceDate}</strong>, before your last payday. Until you update
				it, this number may be wrong.
			{/if}
		</p>
		{#snippet detail()}
			{#if balanceButton}{@render balanceButton()}{/if}
		{/snippet}
	</Notice>
{/if}

{#if view.shortfall}
	{@const shortfall = view.shortfall}
	<Notice tone="danger" testid="shortfall">
		{#snippet title()}You are <span class="figure">{shortfall.short}</span> short{/snippet}
		<p>
			{#if shortfall.cause === 'due'}
				More is due before <strong>{view.until}</strong> than you have.
			{:else if shortfall.cause === 'logged'}
				What you logged since your balance is more than your balance covers. Nothing else is due
				before <strong>{view.until}</strong>.
			{:else if shortfall.cause === 'early'}
				Bills you paid early are more than your balance covers. Nothing else is due before
				<strong>{view.until}</strong>.
			{:else if shortfall.cause === 'earlyHeld'}
				Bills you paid early, together with what is held for yearly bills, are more than your
				balance covers. Nothing else is due before <strong>{view.until}</strong>.
			{:else if shortfall.cause === 'both'}
				Your balance does not cover what you logged since it, together with what is held for yearly
				bills. Nothing else is due before <strong>{view.until}</strong>.
			{:else if shortfall.cause === 'held'}
				Your balance does not cover what is held for yearly bills. Nothing else is due before
				<strong>{view.until}</strong>.
			{:else}
				Your balance is below zero. Nothing else is due before <strong>{view.until}</strong>.
			{/if}
		</p>
		{#snippet detail()}
			{#if shortfall.uncovered.length > 0}
				<h3 class="notice-label" id="uncovered-title">Not covered yet</h3>
				<ul class="lines" data-testid="uncovered" aria-labelledby="uncovered-title">
					{#each shortfall.uncovered as item, i (i)}
						<li>
							{#if item.itemId}
								<a class="row" href={resolve('/schedule/[id]', { id: item.itemId })}>
									<span class="main">{item.name}<span class="sub">Due {item.date}</span></span>
									<span class="money">{item.amount}</span>
								</a>
							{:else}
								<span class="main">{item.name}<span class="sub">Due {item.date}</span></span>
								<span class="money">{item.amount}</span>
							{/if}
						</li>
					{/each}
				</ul>
				<p class="notice-note">
					Open one to skip it or move it to a later day. Money held for yearly bills is already
					taken out.
				</p>
			{/if}
		{/snippet}
	</Notice>
{/if}

{#if quickAdd}{@render quickAdd()}{/if}

<p class="muted based-on" data-testid="based-on">
	Based on your balance of {view.balance} from {view.balanceDate}{#if spent}, less
		{view.expensesTotal} you logged since{#if view.paidEarlyOff}
			and {view.paidEarlyOff} you paid early{/if}{:else if view.paidEarlyOff}, less {view.paidEarlyOff}
		you paid early{/if}{#if view.goalsOff}{spent || view.paidEarlyOff ? ', and' : ', less'}
		<span data-testid="goals-off">{view.goalsOff} you put into goals</span>{/if}.
</p>

{#if spent}
	<h2 id="spent-title">Spent since your balance</h2>
	<ul class="lines" data-testid="expenses-since" aria-labelledby="spent-title">
		{#each pending as item (item.id)}
			<li class="pending" data-testid={item.sent ? 'saved-pending' : 'not-sent'}>
				<span class="main"
					>{item.name}<span class="sub"
						>{item.date} · {#if item.problem}<span class="refused">Not sent: {item.problem}</span
							>{:else if item.sent}Saved{:else}Not sent yet{/if}</span
					></span
				>
				<span class="money">{item.amount}</span>
				{#if item.problem && onremove}
					<button class="btn secondary small" type="button" onclick={() => onremove(item.id)}>
						Remove from this phone
					</button>
				{/if}
			</li>
		{/each}
		{#each view.expenses as item (item.id)}
			<li>
				<a
					class="row"
					href={resolve('/expenses/[id]', { id: String(item.id) })}
					onclick={onexpense}
				>
					<span class="main">{item.name}<span class="sub">{item.date}</span></span>
					<span class="money">{item.amount}</span>
				</a>
			</li>
		{/each}
	</ul>
	<p class="muted" data-testid="expenses-total">Total {view.expensesTotal}</p>
{/if}
{#if quickAdd}
	<p class="muted"><a href={resolve('/expenses')}>See all expenses</a></p>
{/if}

<h2 id="kept-aside">Already spoken for until {view.until}</h2>
{#if view.reserved.length === 0 && view.paidEarlyLines.length === 0 && (view.parts ?? []).length === 0}
	<p class="muted" data-testid="reserved-empty">Nothing is due before then.</p>
{:else}
	{#if marking && (view.reserved.some((r) => r.canMarkEarly) || view.paidEarlyLines.length > 0)}
		<p class="muted" data-testid="paid-early-help">
			Paid one already? Tap Paid early, and say where the money came from. Paid only part? Choose
			half, or type the amount.
		</p>
	{/if}
	{#if marking && markProblem && !rowShowsProblem}<p class="problem" role="alert">
			{markProblem}
		</p>{/if}
	{#if view.reserved.length > 0}
		<ul class="lines" data-testid="reserved">
			{#each view.reserved as item, i (i)}
				<li class="checked" class:marked={payable(item)}>
					{@render check(item.partPaid ? 'part' : 'due')}
					<span class="main"
						>{item.name}<span class="sub"
							>{item.date}{#if item.missed}
								<span class="tag" data-testid="missed-tag">Missed, still owed</span
								>{/if}{#if item.note}<span class="note" data-testid="line-note">{item.note}</span
								>{/if}</span
						></span
					>
					<span class="money">{item.amount}</span>
					{#if payable(item)}
						{@const key = keyOf(item)}
						<!-- Without a script, the page again with its box open. -->
						<form
							method="GET"
							action={resolve('/')}
							class="mark"
							onsubmit={(event) => onpay?.(event, key)}
						>
							<input type="hidden" name="pay" value={key} />
							<button
								class="btn quiet small"
								type="submit"
								aria-label={`Paid early: ${item.name}, ${item.date}`}
								aria-haspopup="dialog"
								aria-controls="pay-early"
								onpointerenter={onpaynear}
								onfocus={onpaynear}>Paid early</button
							>
						</form>
					{/if}
				</li>
			{/each}
		</ul>
		<p class="muted">Total {view.reservedTotal}</p>
	{/if}
	{#if (view.parts ?? []).length > 0}
		<ul class="lines" data-testid="parts-paid">
			{#each view.parts ?? [] as part (part.id)}
				<li class="checked" class:marked={marking && part.canTakeOff}>
					{@render check('part')}
					<span class="main"
						>{part.text}: {part.name}<span class="sub">{part.paidOn}. {part.due}</span></span
					>
					{#if marking && part.canTakeOff}
						<form method="POST" action="?/takeOff" class="mark">
							<input type="hidden" name="partId" value={part.id} />
							<button
								class="btn quiet small"
								type="submit"
								aria-label={`Take off ${part.text}: ${part.name}`}>Take off</button
							>
						</form>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
	{#if view.paidEarlyLines.length > 0}
		<ul class="lines" data-testid="paid-early-lines">
			{#each view.paidEarlyLines as item (`${item.itemId}|${item.originalDate}`)}
				<li class="checked" class:marked={marking}>
					{@render check('paid')}
					<span class="main"
						>{item.name}<span class="sub"
							>{item.date} <span class="label paid">{item.label}</span></span
						></span
					>
					<span class="money">{item.amount}</span>
					{#if marking}<form method="POST" action="?/paid" class="mark">
							<input type="hidden" name="itemId" value={item.itemId} />
							<input type="hidden" name="originalDate" value={item.originalDate} />
							<input type="hidden" name="paid" value="no" />
							<button
								class="btn quiet small"
								type="submit"
								aria-label={`Undo paid early: ${item.name}, ${item.date}`}>Undo</button
							>
						</form>{/if}
				</li>
			{/each}
		</ul>
	{/if}
{/if}

{#snippet check(state: 'paid' | 'part' | 'due')}
	<!-- The same as #lib/ui/CheckMark.svelte, inline: a shared component costs the home screen a script file. -->
	<svg class="check {state}" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
		{#if state === 'due'}
			<circle cx="12" cy="12" r="9.25" />
		{:else}
			<circle cx="12" cy="12" r="10" />
			<path d="M8 12.5 11 15.5 16.5 9" />
		{/if}
	</svg>
{/snippet}

{#if view.setAsides.length > 0}
	<h2>Being saved for a little each payday</h2>
	<ul class="lines" data-testid="set-asides">
		{#each view.setAsides as item, i (i)}
			<li>
				<span class="main">{item.name}<span class="sub">{item.amount} is due {item.due}</span></span
				>
				<span class="money">{item.held} held</span>
			</li>
		{/each}
	</ul>
{/if}

{#if view.incomeSince.length > 0}
	<h2>Pay that has arrived since your balance</h2>
	<ul class="lines" data-testid="income-since">
		{#each view.incomeSince as item, i (i)}
			<li>
				<span class="main">{item.name}<span class="sub">{item.date}</span></span>
				<span class="money">{item.amount}</span>
			</li>
		{/each}
	</ul>
{/if}

<style>
	/* The number and the pencil, at either end of one line; the number fits the rest (figure.css). */
	.number {
		--fit-room: calc(var(--control-height-sm) + var(--space-2));
		container-type: inline-size;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		margin: var(--space-2) 0 var(--space-6);
	}

	.amount {
		margin: 0;
		font-weight: 700;
		line-height: var(--leading-tight);
		font-variant-numeric: tabular-nums;
		color: var(--color-text);
	}

	.amount.negative {
		color: var(--color-warn);
	}

	.label {
		display: inline-block;
		margin-left: var(--space-1);
		padding: 0 var(--space-2);
		border: 1px solid var(--color-accent);
		border-radius: var(--radius-pill);
		color: var(--color-text);
		font-weight: 600;
	}

	/*
	 * A row of what is spoken for: its check on the left, then the name and the amount. Its button
	 * (Paid early, Take off, Undo) sits beside them from 48rem, and under them on a phone.
	 */
	.checked {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		gap: var(--space-2) var(--space-3);
		align-items: center;
	}

	.checked .money {
		justify-self: end;
	}

	.mark {
		grid-column: 2 / -1;
		margin: 0;
	}

	.mark .btn {
		width: 100%;
		min-width: 6rem;
	}

	.note {
		display: block;
		color: var(--color-text);
	}

	@media (min-width: 48rem) {
		.checked.marked {
			grid-template-columns: auto minmax(0, 1fr) auto 9rem;
		}

		/* The last column, also on a part's row, which has no amount. */
		.mark {
			grid-column: -2 / -1;
		}
	}

	.based-on {
		margin: var(--space-3) 0;
	}

	/* Kept on this phone, not saved on the site yet: lined up with the linked rows below it. */
	.pending {
		padding-inline: var(--space-3);
	}

	.pending .refused {
		color: var(--color-caution);
	}

	.pending .btn {
		flex-basis: 100%;
	}
</style>
