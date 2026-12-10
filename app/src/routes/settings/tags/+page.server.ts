import { fail, redirect } from '@sveltejs/kit';
import { getDb } from '#lib/server/db/index.ts';
import { setFlash } from '#lib/server/flash.ts';
import { readForm, requireOwner } from '#lib/server/money/request.ts';
import { addTag, listTagUse } from '#lib/server/money/tags.ts';
import type { Actions, PageServerLoad } from './$types';

// Script is sent: a tap on a tag opens its rename and remove forms in a box over the list
// (TagBox.svelte). Without it, each row is a plain link to the tag's own page.

export const load: PageServerLoad = async ({ locals }) => {
	const ownerId = requireOwner(locals);
	return { tags: await listTagUse(await getDb(), ownerId) };
};

export const actions: Actions = {
	/** Adds one of the person's own tags (ADR-0031). */
	add: async ({ request, locals, cookies }) => {
		const ownerId = requireOwner(locals);
		const form = await readForm(request);
		const added = await addTag(await getDb(), ownerId, form.name);
		if (!added.ok) {
			return fail(400, { add: { value: String(form.name ?? ''), problem: added.problem } });
		}
		setFlash(cookies, 'tag-added');
		redirect(303, '/settings/tags');
	}
};
