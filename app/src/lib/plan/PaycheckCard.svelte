<script lang="ts">
	import { resolve } from '$app/paths';
	import type { PaycheckView } from '#lib/server/money/planView.ts';
	import CheckMark from '#lib/ui/CheckMark.svelte';
	import KebabMenu from '#lib/ui/KebabMenu.svelte';
	import Notice from '#lib/ui/Notice.svelte';

	let {
		paycheck,
		heading = false,
		current = false,
		marking = false,
		onpay
	}: {
		paycheck: PaycheckView;
		heading?: boolean;
		/**
		 * "This paycheck" on the Plan: the pay already received and what it still pays before the next
		 * payday, with the same checks and buttons. No set-asides, no "left over" (that is the number
		 * on Home) and no downloads.
		 */
		current?: boolean;
		/** On the Plan page: a Paid early button on each bill, and the list's three downloads. */
		marking?: boolean;
		/** Paid early was tapped, with a script: the page opens its box instead of loading again. */
		onpay?: (event: SubmitEvent, key: string) => void;
	} = $props();

	type Line = PaycheckView['covers'][number];
	/** Paid, or settled at a payday update: green. Part paid early: grey. Still to pay: a ring. */
	const checkOf = (line: Line) =>
		line.paid || line.paidEarly || line.answered ? 'paid' : line.parts.length > 0 ? 'part' : 'due';

	/** What Undo takes off, for its full name: a bill on the plan is still ahead, so a mark means paid early. */
	function undoWhat(line: { paidEarly: boolean }) {
		return line.paidEarly ? 'Undo paid early' : 'Undo paid';
	}

	const FORMATS = [
		{ format: 'txt', label: 'Text file' },
		{ format: 'pdf', label: 'PDF' },
		{ format: 'docx', label: 'Word' }
	] as const;
</script>

<article
	class="card paycheck"
	id={`paycheck-${paycheck.iso}`}
	data-testid={current ? 'this-paycheck' : 'paycheck'}
	data-payday={paycheck.iso}
>
	<header>
		{#if current}
			<h2>This paycheck</h2>
		{:else if heading}
			<h2>{paycheck.payday}</h2>
		{:else}
			<p class="when">{paycheck.payday}</p>
		{/if}
		<p class="pay">{paycheck.pay}</p>
		{#if marking && !current}
			<!--
				No `download` attribute: the server already sends each file as an attachment with its name,
				so a plain link downloads it and stays on this page. The attribute would hand the request to
				the browser's download manager instead, which leaves out headers a page request carries.
			-->
			<KebabMenu
				label="Download the list for {paycheck.payday}"
				heading="Download this list"
				testid="downloads"
			>
				{#each FORMATS as f (f.format)}
					<li>
						<a
							href={resolve('/plan/[payday]/list.[format]', {
								payday: paycheck.iso,
								format: f.format
							})}>{f.label}</a
						>
					</li>
				{/each}
			</KebabMenu>
		{/if}
	</header>
	{#if current}
		<p class="muted covers-head">
			Paid {paycheck.payday}. Still to pay from it, up to and including {paycheck.ends}:
		</p>
	{:else}
		{#if paycheck.isToday}<p class="muted">Today. This pay has already arrived.</p>{/if}
		{#if paycheck.monthNote}
			<p class="tag" data-testid="month-note">{paycheck.monthNote}</p>
		{/if}
		<p class="muted covers-head">
			Covers everything up to and including {paycheck.ends}
		</p>
	{/if}

	{#if paycheck.covers.length === 0}
		<p class="muted">
			{current
				? 'Nothing is left to pay from it before your next payday.'
				: 'No bills or loan payments fall in this stretch.'}
		</p>
	{:else}
		<ul class="lines" data-testid="covers">
			{#each paycheck.covers as line, i (i)}
				<li data-paid={line.paid ? 'yes' : undefined} class="checked" class:marked={marking}>
					<CheckMark state={checkOf(line)} />
					<span class="main"
						>{line.name}<span class="sub"
							>{line.date}
							{#if line.group}<span class="label">{line.group}</span>{/if}
							{#if line.optional}<span class="label">Optional</span>{/if}
							{#if line.paidEarly}<span class="label paid"
									>Paid early on {line.paidOn}{line.elsewhere ? ', from somewhere else' : ''}</span
								>{:else if line.paid}<span class="label paid">Paid</span
								>{:else if line.answered}<span class="label paid">Paid at your payday update</span
								>{/if}
							{#if line.note}<span class="note" data-testid="line-note">{line.note}</span>{/if}
							{#if line.carryHeldNow}<span class="note" data-testid="held-now"
									>{line.carryHeldNow}</span
								>{/if}</span
						></span
					>
					<span class="money">{line.amount}</span>
					{#if marking}
						{#if line.paid || (line.paidEarly && line.parts.length === 0)}
							<form method="POST" action="?/paid" class="mark">
								<input type="hidden" name="itemId" value={line.itemId} />
								<input type="hidden" name="originalDate" value={line.originalDate} />
								<input type="hidden" name="payday" value={paycheck.iso} />
								<input type="hidden" name="paid" value="no" />
								<button
									class="btn quiet small"
									type="submit"
									aria-label={`${undoWhat(line)}: ${line.name}, ${line.date}`}>Undo</button
								>
							</form>
						{:else if line.canPay}
							{@const key = `${line.itemId}~${line.originalDate}`}
							<!-- A button, as it opens a box; without a script, this page again with the box open. -->
							<form
								method="GET"
								action={resolve('/plan')}
								class="mark"
								onsubmit={(event) => onpay?.(event, key)}
							>
								<input type="hidden" name="pay" value={key} />
								<button
									class="btn quiet small"
									type="submit"
									aria-label={`Paid early: ${line.name}, ${line.date}`}
									aria-haspopup="dialog"
									aria-controls="pay-early">Paid early</button
								>
							</form>
						{/if}
						{#each line.parts as part (part.id)}
							<form method="POST" action="?/takeOff" class="part">
								<input type="hidden" name="partId" value={part.id} />
								<input type="hidden" name="payday" value={paycheck.iso} />
								<span
									>Paid {part.amount} early on {part.paidOn}{part.elsewhere
										? ', from somewhere else'
										: ''}</span
								>
								<button
									class="btn quiet small"
									type="submit"
									aria-label={`Take off ${part.amount}: ${line.name}, ${line.date}`}
									>Take off</button
								>
							</form>
						{/each}
					{/if}
				</li>
			{/each}
		</ul>
	{/if}

	<!-- "This paycheck" has no set-asides and no foot: what is left of that pay is the number on Home. -->
	{#if !current && paycheck.setAsides.length > 0}
		<p class="muted">Put aside from this paycheck for bills that are further off:</p>
		<ul class="lines" data-testid="set-asides">
			{#each paycheck.setAsides as line, i (i)}
				<li>
					<span class="main">{line.name}<span class="sub">{line.due}</span></span>
					<span class="money">{line.share}</span>
				</li>
			{/each}
		</ul>
	{/if}

	{#if !current && paycheck.short}
		<Notice tone="danger" level={3} testid="short">
			{#snippet title()}<span class="figure">{paycheck.shortBy}</span> short{/snippet}
			<p>This paycheck cannot cover everything in this stretch.</p>
		</Notice>
	{:else if !current}
		<p class="left card-foot" data-testid="left">
			<span>Left over</span>
			<strong>{paycheck.left}</strong>
		</p>
	{/if}
</article>

<style>
	/* The day on the left; the pay, and the menu when there is one, on the right. */
	header {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1) var(--space-2);
		align-items: center;
	}

	header h2,
	header .when {
		flex: 1 1 auto;
		margin: 0;
		font-size: var(--text-base);
		font-weight: 600;
	}

	.pay {
		margin: 0;
		font-size: var(--text-lg);
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}

	.paycheck p.muted {
		margin: var(--space-1) 0;
	}

	.covers-head {
		margin-top: var(--space-3);
	}

	.paycheck .tag {
		margin: var(--space-2) 0;
	}

	.left {
		display: flex;
		gap: var(--space-4);
		justify-content: space-between;
		align-items: baseline;
		font-variant-numeric: tabular-nums;
	}

	/* The card's foot draws its own line above it, so no list in the card has one under its last row. */
	.lines > li:last-child {
		border-bottom: 0;
	}

	/* The owner's own labels: quieter than a warning tag, since nothing is wrong. */
	.label {
		display: inline-block;
		margin-left: var(--space-1);
		padding: 0 var(--space-2);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-pill);
	}

	.label.paid {
		border-color: var(--color-accent);
		color: var(--color-text);
		font-weight: 600;
	}

	/*
	 * A bill: its check on the left, then the name and date, then the amount. On the Plan its button
	 * (Paid early, Undo) sits beside them from 48rem, and under them on a phone, full width. A part
	 * paid early has its own line under the bill, with Take off.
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

	.mark,
	.part {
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

	.part {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2) var(--space-4);
		align-items: center;
		justify-content: space-between;
	}

	.part .btn {
		width: auto;
	}

	@media (min-width: 48rem) {
		.checked.marked {
			grid-template-columns: auto minmax(0, 1fr) auto 9rem;
		}

		.mark {
			grid-column: -2 / -1;
		}
	}

	/* The paycheck's footer lines share one rule above and one rhythm, on the card's own edges. */
	.card-foot {
		margin: var(--space-4) 0 0;
		padding-top: var(--space-4);
		border-top: 1px solid var(--color-border);
	}
</style>
