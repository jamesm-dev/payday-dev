<script lang="ts" module>
	/**
	 * A payment the box can pay: one still to pay, before its day. `amount` is what is left of it,
	 * the "Full" choice; `leftField` is that amount as a field value, and only a payment that has it
	 * is offered. `payday` is the paycheck it falls in, on the Plan: sent back with the form, so the
	 * page returns to that paycheck, and the close link goes there too.
	 */
	export type Payable = {
		itemId?: string;
		originalDate?: string;
		name: string;
		date: string;
		note?: string | null;
		amount: string;
		leftField?: string;
		leftMinor?: number;
		half?: { amount: string; field: string };
		payday?: string;
		/** False for a bill after the next payday: the number does not hold it back yet, so paying it comes off the number. */
		held?: boolean;
	};
</script>

<script lang="ts">
	import '#lib/styles/controls.css';
	import '#lib/styles/modal.css';
	import Modal from '#lib/ui/Modal.svelte';

	/**
	 * "Paid early" in a box: Full, Half, or another amount, then Pay. The same box on Home and on
	 * the Plan. Home does not load it with its first JavaScript (its 60 KB budget, SPECS): its
	 * +page.ts imports it when the page opens with the box, and Paid early does on a tap.
	 */
	let {
		items,
		paying,
		closeHref,
		markProblem,
		markTyped,
		onclose
	}: {
		/** The page's payments; those with a `leftField` can be paid early. */
		items: Payable[];
		/** The payment whose box is open (`itemId~originalDate`), if any. */
		paying?: string;
		/** The page without the box, for its close link when there is no script. */
		closeHref: string;
		markProblem?: string;
		/** What was typed in a refused "Paid early", so the box shows it again with the words. */
		markTyped?: { itemId: string; originalDate: string; amount: string; from?: 'elsewhere' };
		onclose: () => void;
	} = $props();

	const keyOf = (r: { itemId?: string; originalDate?: string }) => `${r.itemId}~${r.originalDate}`;
	/** The payment in the open box: one still offered, so a stale address opens nothing. */
	const payItem = $derived(
		paying ? items.find((r) => r.leftField && r.itemId && keyOf(r) === paying) : undefined
	);
	/** The last one shown, so the box keeps its words while it slides away. */
	let closing = $state<Payable>();
	$effect(() => {
		if (payItem) closing = payItem;
	});
	const item = $derived(payItem ?? closing);

	/** In the box: what was refused, the choice it was, and what was typed for another amount. */
	const refusedTyped = $derived(
		item && markTyped && keyOf(markTyped) === keyOf(item) ? markTyped : undefined
	);
	const refused = $derived(refusedTyped?.amount);
	/** "Paid from": the account unless a refused try said somewhere else. */
	const elsewhere = $derived(refusedTyped?.from === 'elsewhere');
	const choice = $derived(
		refused === undefined || refused === item?.leftField
			? 'full'
			: refused === item?.half?.field
				? 'half'
				: 'other'
	);

	/** "Another amount" ticked: straight into its field. */
	function toOther() {
		document.getElementById('pay-other')?.focus();
	}
</script>

<Modal
	id="pay-early"
	title={item ? `Paid early: ${item.name}` : 'Paid early'}
	open={!!payItem}
	closeHref={item?.payday ? `${closeHref}#paycheck-${item.payday}` : closeHref}
	{onclose}
>
	{#if item}
		<form method="POST" action="?/paid" class="pay-early" data-testid="pay-early">
			<input type="hidden" name="itemId" value={item.itemId} />
			<input type="hidden" name="originalDate" value={item.originalDate} />
			<input type="hidden" name="paid" value="yes" />
			<input type="hidden" name="shownLeft" value={item.leftMinor} />
			{#if item.payday}<input type="hidden" name="payday" value={item.payday} />{/if}
			<p class="muted">
				Due {item.date}.{#if item.note}
					{item.note}.{/if}
			</p>
			<fieldset class="choices">
				<legend>How much did you pay?</legend>
				<label class="choice">
					<input type="radio" name="amount" value={item.leftField} checked={choice === 'full'} />
					<span class="what">Full</span>
					<span class="money">{item.amount}</span>
				</label>
				{#if item.half}
					<label class="choice">
						<input type="radio" name="amount" value={item.half.field} checked={choice === 'half'} />
						<span class="what">Half</span>
						<span class="money">{item.half.amount}</span>
					</label>
				{/if}
				<label class="choice">
					<input
						type="radio"
						name="amount"
						value="other"
						checked={choice === 'other'}
						onchange={toOther}
					/>
					<span class="what">Another amount</span>
				</label>
				<!-- Shown only while "Another amount" is ticked (CSS, so it needs no script). -->
				<div class="field other">
					<label for="pay-other">Amount you paid</label>
					<input
						id="pay-other"
						name="otherAmount"
						inputmode="decimal"
						autocomplete="off"
						value={choice === 'other' ? refused : ''}
						aria-describedby="pay-other-hint"
						aria-invalid={choice === 'other' && markProblem ? 'true' : undefined}
					/>
					<small class="hint" id="pay-other-hint">Up to {item.amount}.</small>
				</div>
			</fieldset>
			<fieldset class="choices">
				<legend>Paid from</legend>
				<label class="choice">
					<input type="radio" name="from" value="account" checked={!elsewhere} />
					<span class="what">Your account</span>
				</label>
				<label class="choice">
					<input type="radio" name="from" value="elsewhere" checked={elsewhere} />
					<span class="what">Somewhere else: cash, another account or a wallet</span>
				</label>
			</fieldset>
			<!-- What it does to the number, for the choice ticked (CSS, so it needs no script). -->
			{#if item.held === false}
				<p class="muted from-account" data-testid="pay-effect">
					It comes off your number now, and its paycheck stops keeping money for it.
				</p>
				<p class="muted from-elsewhere" data-testid="pay-effect">
					Your number stays the same: the money did not leave your account. Its paycheck stops
					keeping money for it.
				</p>
			{:else}
				<p class="muted from-account" data-testid="pay-effect">
					Your number stays the same: the money was kept aside for it.
				</p>
				<p class="muted from-elsewhere" data-testid="pay-effect">
					Your number goes up by what you paid: it was kept aside, and your account still has it.
				</p>
			{/if}
			{#if refused !== undefined && markProblem}
				<p class="problem" role="alert">{markProblem}</p>
			{/if}
			<div class="actions">
				<button class="btn" type="submit">Pay</button>
			</div>
		</form>
	{/if}
</Modal>
