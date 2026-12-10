import { error, fail, redirect } from '@sveltejs/kit';
import { primaryPay } from '#lib/domain/periods.ts';
import { ruleText } from '#lib/format.ts';
import { getDb } from '#lib/server/db/index.ts';
import { setFlash } from '#lib/server/flash.ts';
import { itemId, mustGetItem, ruleFields, toDecimal } from '#lib/server/money/itemPage.ts';
import { readForm, requireOwner } from '#lib/server/money/request.ts';
import {
	getOwner,
	listGroups,
	listItems,
	loadPlan,
	ownerToday,
	setItemLabels,
	updateItem
} from '#lib/server/money/store.ts';
import { TagRefused, itemTagNames, listTags } from '#lib/server/money/tags.ts';
import { checkItemFields, checkLabels, startsOnFor } from '#lib/server/money/validate.ts';
import type { Actions, PageServerLoad } from './$types';

/*
 * Editing one pay, bill or loan payment, on a page of its own, as adding one is
 * (`/schedule/new/[kind]`). A plain form that works the same with JavaScript off.
 */

export const load: PageServerLoad = async ({ params, locals }) => {
	const ownerId = requireOwner(locals);
	const id = itemId(params);
	const db = await getDb();
	const plan = await loadPlan(db, ownerId, new Date());
	const item = plan.items.find((i) => i.id === String(id));
	if (!item) error(404, 'Not found');

	return {
		item: { id: item.id, kind: item.kind, name: item.name },
		values: {
			name: item.name,
			amount: toDecimal(item.amount),
			repeat: item.rule.kind,
			date: 'anchor' in item.rule ? item.rule.anchor : '',
			day: 'day' in item.rule ? String(item.rule.day) : '',
			day2: item.rule.kind === 'twiceMonthly' ? String(item.rule.day2) : ''
		},
		// The main pay's rhythm is changed in Settings, so the form shows it in words.
		mainRule:
			item.kind === 'income' && primaryPay(plan.items).some((i) => i.id === item.id)
				? ruleText(item.rule)
				: null,
		labels: {
			group: item.group ?? '',
			optional: item.optional === true,
			tags: item.kind === 'income' ? '' : (await itemTagNames(db, ownerId, id)).join(', ')
		},
		// Bills and loan payments say what they are for; pay is not spending (ADR-0031).
		tags: item.kind === 'income' ? null : (await listTags(db, ownerId)).map((t) => t.name),
		groups: listGroups(plan.items)
	};
};

export const actions: Actions = {
	default: async ({ params, request, locals, cookies }) => {
		const ownerId = requireOwner(locals);
		const db = await getDb();
		const id = itemId(params);
		const item = await mustGetItem(db, ownerId, id);
		const form = await readForm(request);
		// The main pay keeps its rhythm here: only its name and amount come from the form.
		const main =
			item.kind === 'income' &&
			primaryPay(await listItems(db, ownerId)).some((i) => i.id === item.id);
		const checked = checkItemFields(item.kind, main ? { ...form, ...ruleFields(item.rule) } : form);
		// Pay has no group or optional mark: it is the top of the list, not a line on it.
		const labels =
			item.kind === 'income'
				? ({ ok: true, value: { group: null, optional: false, tags: [] } } as const)
				: checkLabels(form);
		const typed = {
			values: {
				name: String(form.name ?? ''),
				amount: String(form.amount ?? ''),
				repeat: String(form.repeat ?? ''),
				date: String(form.date ?? ''),
				day: String(form.day ?? ''),
				day2: String(form.day2 ?? '')
			},
			labels: {
				group: String(form.group ?? ''),
				optional: form.optional === 'yes',
				tags: String(form.tags ?? '')
			}
		};
		if (!checked.ok || !labels.ok) {
			return fail(400, {
				...typed,
				problems: {
					...(checked.ok ? {} : checked.problems),
					...(labels.ok ? {} : labels.problems)
				} as Record<string, string>
			});
		}
		const today = ownerToday(await getOwner(db, ownerId), new Date());
		// The history starts again only if the rule itself changed; a new name or amount keeps it.
		const sameRule = JSON.stringify(checked.value.rule) === JSON.stringify(item.rule);
		let startsOn = sameRule ? item.startsOn : startsOnFor(checked.value.rule, today);
		if (item.endsOn && startsOn > item.endsOn) startsOn = item.endsOn;
		// A change to how it repeats is refused while a payment of it is marked paid early, and new
		// tags past the most a person keeps are refused: nothing is saved then, labels included, and
		// the form keeps what was typed.
		let refused: Record<string, string> | null;
		try {
			refused = await db.transaction(async (tx) => {
				const updated = await updateItem(tx, ownerId, id, {
					...checked.value,
					startsOn,
					endsOn: item.endsOn
				});
				if (!updated.ok) return { repeat: updated.message };
				await setItemLabels(tx, ownerId, id, {
					...labels.value,
					tags: item.kind === 'income' ? undefined : labels.value.tags
				});
				return null;
			});
		} catch (e) {
			if (!(e instanceof TagRefused)) throw e;
			refused = { tags: e.message };
		}
		if (refused !== null) return fail(400, { ...typed, problems: refused });
		setFlash(cookies, 'changes-saved');
		redirect(303, '/schedule');
	}
};
