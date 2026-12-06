<script lang="ts">
	import '#lib/styles/controls.css';
	import Notice from '#lib/ui/Notice.svelte';
	import PayEarlyBox, { type Payable } from '#lib/ui/PayEarlyBox.svelte';
	import { pushState, replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import PaycheckCard from '#lib/plan/PaycheckCard.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	/** Every bill still open to "Paid early", on "This paycheck" and the six paychecks, for the box. */
	const payables = $derived<Payable[]>(
		data.plan.state === 'ready'
			? [...(data.plan.current ? [data.plan.current] : []), ...data.plan.paychecks].flatMap((p) =>
					p.covers
						.filter((c) => c.canPay)
						.map((c) => ({
							itemId: c.itemId,
							originalDate: c.originalDate,
							name: c.name,
							date: c.date,
							note: c.note,
							amount: c.left,
							leftField: c.leftField,
							leftMinor: c.leftMinor,
							half: c.half,
							payday: p.iso,
							held: c.heldNow
						}))
				)
			: []
	);

	/** A refused "Paid early": what was typed, shown again in its box. */
	const typed = $derived(form?.problems?.paid ? form.typed : undefined);
	const keyOf = (r: { itemId?: string; originalDate?: string }) => `${r.itemId}~${r.originalDate}`;
	/** A refusal no box can show (a stale page, a part that could not come off) shows at the top. */
	const topProblem = $derived(
		form?.problems?.paid && !(typed && payables.some((p) => keyOf(p) === keyOf(typed)))
			? form.problems.paid
			: null
	);

	/*
	 * The box is open when the page was asked for it (`?pay=`: Paid early without a script, or a
	 * reload), when a payment in it was refused, or when Paid early opened it with a script, which
	 * adds a history entry so the back button closes it.
	 */
	let payDismissed = $state(false);
	const paying = $derived.by(() => {
		if (typeof page.state.paying === 'string') return page.state.paying;
		if (payDismissed) return undefined;
		return page.url.searchParams.get('pay') ?? (typed ? keyOf(typed) : undefined);
	});

	function openPay(event: SubmitEvent, key: string) {
		event.preventDefault();
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve()d, then adds ?pay=
		pushState(`${resolve('/plan')}?pay=${encodeURIComponent(key)}`, { paying: key });
	}

	function closePay() {
		if (page.state.paying) {
			history.back();
		} else {
			payDismissed = true;
			replaceState(resolve('/plan'), {});
		}
	}
</script>

<svelte:head>
	<title>Your next paychecks - Payday</title>
</svelte:head>

<main class="page">
	<PageHeader
		title="Your next six paychecks"
		description="Each paycheck pays for everything up to your following payday. A bill due on a payday comes out of the paycheck before it. Yearly and quarterly bills are saved for a little each payday."
	/>
	<p class="muted explain">
		Did you pay a bill before its day? Tap Paid early, choose the whole of it, half, or the amount
		you paid, and say where the money came from. The box says what that does to your number. The
		paycheck stops keeping money for it, your list marks it with a /, and your next payday update
		has it ticked already. Tapped by mistake? Tap Undo and your number goes back to what it was.
	</p>
	{#if topProblem}
		<Notice tone="danger" role="alert"><p>{topProblem}</p></Notice>
	{/if}

	{#if data.plan.state === 'empty'}
		<Notice tone="caution" title="No paychecks to show">
			<p>Add your pay to the schedule, and your paychecks appear here.</p>
			{#snippet detail()}
				<a class="btn small" href={resolve('/schedule')}>Open the schedule</a>
			{/snippet}
		</Notice>
	{:else}
		{#if data.plan.current}
			<div class="this-paycheck">
				<PaycheckCard paycheck={data.plan.current} current marking onpay={openPay} />
			</div>
		{/if}
		{#if data.plan.owed.length > 0}
			<section class="owed" data-testid="owed-before" aria-labelledby="owed-title">
				<h2 id="owed-title">Still owed from before</h2>
				<p class="muted">
					Your number already holds this back. Say it was paid at your next payday update.
				</p>
				<ul class="lines">
					{#each data.plan.owed as item, i (i)}
						<li>
							<span class="main"
								>{item.name}<span class="sub">{item.text}, held back now</span></span
							>
							<span class="money">{item.amount}</span>
						</li>
					{/each}
				</ul>
			</section>
		{/if}
		<div class="paychecks" data-testid="paychecks">
			{#each data.plan.paychecks as paycheck (paycheck.iso)}
				<PaycheckCard {paycheck} heading marking onpay={openPay} />
			{/each}
		</div>
	{/if}

	<p class="more"><a href={resolve('/loans')}>What I owe, and when I will be free of it</a></p>
</main>

<!-- Over the page, not part of it: outside main, so the page ends where its content does. -->
<PayEarlyBox
	items={payables}
	{paying}
	closeHref={resolve('/plan')}
	markProblem={form?.problems?.paid}
	markTyped={typed}
	onclose={closePay}
/>

<style>
	.explain {
		margin: 0 0 var(--space-6);
	}

	.owed,
	.this-paycheck {
		margin: 0 0 var(--space-6);
	}

	.more {
		margin-top: var(--space-8);
		font-size: var(--text-sm);
	}

	.more a {
		color: var(--color-text-muted);
	}
</style>
