<script lang="ts">
	import DateField from '#lib/ui/DateField.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import '#lib/styles/controls.css';
	import { resolve } from '$app/paths';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const typedEnd = $derived(form && 'typedEnd' in form ? form.typedEnd : '');
	const resumeProblem = $derived(form && form.action === 'resume' ? form.problems.endsOn : null);
	const endProblems = $derived(form && form.action === 'end' ? form.problems : null);
	/** A skip or change that was refused, with the payment it was for. */
	const paymentFailed = $derived(
		form && (form.action === 'skip' || form.action === 'change' || form.action === 'undo')
			? form
			: null
	);
	const WORDS = { income: 'pay', bill: 'bill', 'loan-payment': 'loan payment' };
</script>

<svelte:head>
	<title>{data.item.name} - Payday</title>
</svelte:head>

<main class="page">
	<PageHeader
		title={data.item.name}
		back={{ href: resolve('/schedule'), label: 'Pay and bills' }}
		description={`${data.item.amount}. ${data.item.rule}.${data.item.ended ? ` Ended ${data.item.endsOn}.` : ''}`}
	>
		{#snippet tool()}
			<!-- Editing is a page of its own, as adding one is. -->
			<a
				class="icon-btn"
				href={resolve('/schedule/[id]/edit', { id: data.item.id })}
				aria-label={`Edit this ${WORDS[data.item.kind]}`}
			>
				<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
					<path d="M4 20h4L19 9l-4-4L4 16z" />
					<path d="M13.5 6.5l4 4" />
				</svg>
			</a>
		{/snippet}
	</PageHeader>

	<h2>Coming up</h2>
	<p class="muted">
		Skip one payment, or change its date or amount, without changing the rest. You can undo it.
	</p>
	{#if paymentFailed}
		<Notice tone="danger" role="alert">
			{#each Object.values(paymentFailed.problems) as problem (problem)}<p>{problem}</p>{/each}
		</Notice>
	{/if}
	{#if data.payments.length === 0}
		<p class="muted">No more payments are coming.</p>
	{:else}
		<ul class="lines payments" data-testid="payments">
			{#each data.payments as p (p.originalDate)}
				<li data-original={p.originalDate}>
					<span class="main">
						{p.date}
						{#if p.status === 'skipped'}<span class="tag">Skipped</span>{/if}
						{#if p.status === 'changed'}<span class="tag">Changed</span>
							<span class="sub">Was {p.was}</span>{/if}
					</span>
					<span class="money" class:struck={p.status === 'skipped'}>{p.amount}</span>
					<div class="payment-actions">
						{#if p.status === 'normal'}
							<form class="one-tap" method="POST" action="?/skip">
								<input type="hidden" name="originalDate" value={p.originalDate} />
								<button class="btn quiet" type="submit" aria-label={`Skip ${p.date}`}>Skip</button>
							</form>
						{:else}
							<form class="one-tap" method="POST" action="?/undo">
								<input type="hidden" name="originalDate" value={p.originalDate} />
								<button class="btn quiet" type="submit" aria-label={`Undo ${p.date}`}>Undo</button>
							</form>
						{/if}
						{#if p.status !== 'skipped'}
							{@const retry =
								paymentFailed?.action === 'change' && paymentFailed.originalDate === p.originalDate
									? paymentFailed.typed
									: null}
							<details class="fold change" open={retry ? true : undefined}>
								<summary>Change</summary>
								<form method="POST" action="?/change">
									<input type="hidden" name="originalDate" value={p.originalDate} />
									<div class="field-row">
										<DateField
											id={`change-date-${p.originalDate}`}
											name="date"
											label="New date"
											value={retry ? retry.date : p.newDate}
										/>
										<div class="field">
											<label for={`change-amount-${p.originalDate}`}>New amount</label>
											<input
												id={`change-amount-${p.originalDate}`}
												name="amount"
												inputmode="decimal"
												autocomplete="off"
												defaultValue={retry ? retry.amount : p.amountField}
											/>
										</div>
										<button class="btn" type="submit">Save this change</button>
									</div>
								</form>
							</details>
						{/if}
					</div>
				</li>
			{/each}
		</ul>
	{/if}

	{#if data.item.kind !== 'income'}
		<section class="card loan-card" aria-labelledby="loan-heading" data-testid="loan-section">
			<div class="loan-head">
				<span class="loan-icon" aria-hidden="true">
					<svg viewBox="0 0 24 24" focusable="false">
						<rect x="3" y="6" width="18" height="13" rx="2" />
						<path d="M3 10.5h18M7 15h4" />
					</svg>
				</span>
				<h2 id="loan-heading">{data.loan ? 'Part of a loan' : 'Is this a loan?'}</h2>
			</div>
			{#if data.loan}
				<p class="loan-lead" data-testid="loan-link">
					This is the payment for <strong>{data.loan.name}</strong>.
					<span class="muted">It is counted once in your number.</span>
				</p>
				<div class="actions">
					<a class="btn secondary" href={resolve('/loans/[id]', { id: data.loan.id })}
						>See {data.loan.name}</a
					>
				</div>
			{:else}
				<p class="muted">
					If you are paying off a card, a loan or a plan, connect this payment to it. Payday then
					tracks what is left and when you will be free of it, and lists this under Loan payments.
					Your number does not change.
				</p>
				<form method="GET" action={resolve('/loans/new')}>
					<input type="hidden" name="item" value={data.item.id} />
					<div class="actions">
						<button class="btn secondary" type="submit">This is a loan</button>
					</div>
				</form>
			{/if}
		</section>
	{/if}

	<h2>{data.item.ended ? 'This has ended' : 'Stop this'}</h2>
	{#if data.item.ended}
		<p class="muted">
			It ended on {data.item.endsOn}. Past payments are kept. Changed your mind?
		</p>
		{#if resumeProblem}
			<Notice tone="danger" role="alert">
				<p>{resumeProblem}</p>
				<p><a href={resolve('/settings/pay')}>How often you are paid</a></p>
			</Notice>
		{/if}
		<form method="POST" action="?/resume">
			<div class="actions">
				<button class="btn secondary" type="submit">Bring it back</button>
			</div>
		</form>
	{:else}
		<p class="muted">
			Nothing is deleted: the payments up to the last date stay, and none come after it.
		</p>
		{#if data.mainRule}
			<p class="muted">
				This is your main pay. <a href={resolve('/settings/pay')}>Change how often you are paid</a>
				in Settings.
			</p>
		{/if}
		<form method="POST" action="?/end">
			<div class="field-row">
				<DateField
					id="end-endsOn"
					name="endsOn"
					label="Last date it applies"
					value={endProblems ? typedEnd : data.today}
					problem={endProblems?.endsOn}
				/>
				<button class="btn danger" type="submit">End it</button>
			</div>
		</form>
	{/if}
</main>

<style>
	/*
	 * Skip (or Undo) and Change share a line and stay on it when Change opens: Skip floats left, and
	 * the change form opens below them on the whole width, so the Change button never moves.
	 */
	.payment-actions {
		display: flow-root;
		flex: 1 1 100%;
	}

	.one-tap {
		float: left;
		margin-right: var(--space-3);
	}

	.payment-actions details.change {
		margin: 0;
	}

	.payment-actions details.change > summary {
		display: inline-flex;
		padding: 0 var(--space-2);
	}

	.payment-actions details.change > form {
		clear: left;
		padding-top: var(--space-3);
	}

	.struck {
		text-decoration: line-through;
	}

	/* "Is this a loan?" on a card of its own: an icon, the question or the answer, then one action. */
	.loan-card {
		margin-top: var(--space-10);
	}

	.loan-head {
		display: flex;
		align-items: center;
		gap: var(--space-3);
	}

	.loan-icon {
		display: grid;
		flex: none;
		place-items: center;
		width: var(--control-height-sm);
		height: var(--control-height-sm);
		border-radius: var(--radius-pill);
		background: color-mix(in srgb, var(--color-accent) 16%, transparent);
		color: var(--color-accent);
	}

	.loan-icon svg {
		width: var(--space-6);
		height: var(--space-6);
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.loan-card .loan-head h2 {
		margin: 0;
		font-size: var(--text-lg);
	}

	.loan-card p {
		margin: var(--space-4) 0 0;
	}

	.loan-lead strong {
		font-weight: 600;
	}

	.loan-lead .muted {
		display: block;
		margin-top: var(--space-1);
	}

	.loan-card .actions {
		margin-top: var(--space-5);
	}
</style>
