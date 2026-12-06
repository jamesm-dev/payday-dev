<script lang="ts">
	import '#lib/styles/controls.css';
	import '#lib/styles/datefield.css';
	import { tick, type Component, type ComponentProps } from 'svelte';
	import type DateField from './DateField.svelte';

	/**
	 * DateField for a panel that starts closed (the home screen's "Update my balance" and "Another
	 * day"), where its code would otherwise weigh on every visit. Until the panel is touched it is
	 * the plain date box DateField draws before its script runs, so the server, a phone without
	 * JavaScript and the first paint all get a working field. Touched or opened, DateField loads and
	 * takes its place, keeping anything typed and the focus.
	 */
	type Props = ComponentProps<typeof DateField>;
	let props: Props = $props();

	let Full = $state<Component<Props> | null>(null);
	/** What the plain box held when DateField took over. */
	let typed = $state<string | undefined>();
	/** The plain box's field; gone once DateField has taken its place. */
	let field: HTMLElement | undefined = $state();

	const hintId = $derived(`${props.id}-hint`);
	const problemId = $derived(`${props.id}-problem`);
	const describedBy = $derived(
		[props.hint ? hintId : '', props.problem ? problemId : ''].filter(Boolean).join(' ') ||
			undefined
	);

	$effect(() => {
		const plain = field;
		if (!plain) return;
		const panel = plain.closest('details');
		let asked = false;
		const load = async () => {
			if (asked) return;
			asked = true;
			const { default: loaded } = await import('./DateField.svelte');
			const input = plain.querySelector('input');
			const focused = !!input && document.activeElement === input;
			typed = input?.value;
			Full = loaded;
			if (focused) {
				await tick();
				document.getElementById(props.id)?.focus();
			}
		};
		if (!panel || panel.open) {
			void load();
			return;
		}
		// A finger or a mouse heading for the panel starts the load, so it is usually in by the time
		// the panel opens.
		const opened = () => panel.open && void load();
		const near = () => void load();
		panel.addEventListener('toggle', opened);
		panel.addEventListener('pointerenter', near);
		panel.addEventListener('focusin', near);
		return () => {
			panel.removeEventListener('toggle', opened);
			panel.removeEventListener('pointerenter', near);
			panel.removeEventListener('focusin', near);
		};
	});
</script>

{#if Full}
	<Full {...props} value={typed ?? props.value} />
{:else}
	<div class="field {props.class ?? ''}" bind:this={field}>
		<label for={props.id}>{props.label}</label>
		<div class="datefield">
			<input
				id={props.id}
				type="date"
				name={props.name}
				defaultValue={props.value ?? ''}
				min={props.min}
				max={props.max}
				required={props.required ?? false}
				aria-describedby={describedBy}
				aria-invalid={props.problem ? 'true' : undefined}
			/>
		</div>
		{#if props.hint}<small class="hint" id={hintId}>{props.hint}</small>{/if}
		{#if props.problem}<p class="problem" id={problemId}>{props.problem}</p>{/if}
	</div>
{/if}
