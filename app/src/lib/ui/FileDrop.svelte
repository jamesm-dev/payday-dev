<script lang="ts">
	/**
	 * A file field as a drop zone: drop a file on it or click it to browse. The real file input is
	 * stretched, invisible, over the whole zone, so the browser itself opens the picker on a click and
	 * takes a drop, with no JavaScript. With JavaScript the zone also shows the chosen file's name and
	 * lights up while a file is dragged over it. The input keeps its name, `accept` and label, so the
	 * form posts exactly what a bare file input posted.
	 */
	let {
		name,
		label,
		accept,
		required = false,
		invalid = false,
		describedby,
		title = 'Drop your file here',
		hint = 'or choose a file'
	}: {
		name: string;
		label: string;
		accept?: string;
		required?: boolean;
		invalid?: boolean;
		describedby?: string;
		title?: string;
		hint?: string;
	} = $props();

	const labelId = $props.id();

	// Left unbound: hydration rewrites bound values, and an empty field is the honest start.
	let chosen = $state<string | null>(null);
	let over = $state(false);

	function picked(event: Event) {
		const files = (event.currentTarget as HTMLInputElement).files;
		chosen = files && files.length > 0 ? files[0].name : null;
		over = false;
	}

	function leave(event: DragEvent) {
		// Moving between the zone's own parts is not leaving it.
		const to = event.relatedTarget;
		if (!(to instanceof Node) || !(event.currentTarget as HTMLElement).contains(to)) over = false;
	}
</script>

<div class="filedrop">
	<span class="label" id="{labelId}-label">{label}</span>
	<div
		class="zone"
		class:over
		class:chosen={chosen !== null}
		class:invalid
		role="presentation"
		ondragenter={() => (over = true)}
		ondragover={() => (over = true)}
		ondragleave={leave}
		ondrop={() => (over = false)}
	>
		<input
			class="input"
			{name}
			type="file"
			{accept}
			{required}
			aria-labelledby="{labelId}-label"
			aria-invalid={invalid ? 'true' : undefined}
			aria-describedby={describedby}
			onchange={picked}
		/>
		<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
			<path
				d="M12 16V4m0 0L7 9m5-5 5 5"
				stroke-width="2"
				stroke-linecap="round"
				stroke-linejoin="round"
			/>
			<path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" stroke-width="2" stroke-linecap="round" />
		</svg>
		<span class="title">{title}</span>
		<span class="hint">{hint}</span>
		<span class="file" data-testid="file-drop-name" aria-live="polite">{chosen ?? ''}</span>
	</div>
</div>

<style>
	.filedrop {
		margin: 0 0 var(--space-3);
	}

	.label {
		display: block;
		margin-bottom: var(--space-2);
		font-size: var(--text-sm);
		font-weight: 500;
		color: var(--color-text);
	}

	.zone {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: var(--space-1);
		box-sizing: border-box;
		min-height: calc(var(--space-16) * 2);
		padding: var(--space-6) var(--space-4);
		border: 2px dashed var(--color-border);
		border-radius: var(--radius-4);
		background: var(--color-surface-2);
		color: var(--color-text);
		text-align: center;
	}

	@media (prefers-reduced-motion: no-preference) {
		.zone {
			transition:
				border-color var(--motion-fast) var(--ease-out),
				background-color var(--motion-fast) var(--ease-out);
		}
	}

	/* The real input, invisible, over the whole zone: a click opens the picker, a drop sets the file. */
	.input {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		margin: 0;
		opacity: 0;
		cursor: pointer;
	}

	.zone:hover,
	.zone.over {
		border-color: var(--color-accent);
	}

	.zone.over {
		background: var(--color-surface);
	}

	.zone:has(.input:focus-visible) {
		border-color: var(--color-accent);
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
	}

	.zone.invalid {
		border-color: var(--color-warn);
	}

	.icon {
		width: var(--space-8);
		height: var(--space-8);
		color: var(--color-accent);
	}

	.title {
		font-size: var(--text-base);
		font-weight: 600;
	}

	.hint {
		font-size: var(--text-sm);
		color: var(--color-text-muted);
	}

	.file {
		max-width: 100%;
		font-size: var(--text-sm);
		font-weight: 500;
		overflow-wrap: anywhere;
	}

	.file:not(:empty) {
		margin-top: var(--space-2);
		padding: var(--space-1) var(--space-3);
		border-radius: var(--radius-pill);
		background: var(--color-surface);
		color: var(--color-accent);
	}
</style>
