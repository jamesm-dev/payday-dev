import { error, fail, redirect } from '@sveltejs/kit';
import { getDb } from '#lib/server/db/index.ts';
import { setFlash } from '#lib/server/flash.ts';
import { readForm, requireOwner } from '#lib/server/money/request.ts';
import { listTagUse, removeTag, renameTag } from '#lib/server/money/tags.ts';
import type { Actions, PageServerLoad } from './$types';

// Plain forms: no script needed, so none is sent.
export const csr = false;

function tagId(params: { id: string }): number {
	if (!/^\d{1,9}$/.test(params.id)) error(404, 'Not found');
	return Number(params.id);
}

export const load: PageServerLoad = async ({ params, locals }) => {
	const ownerId = requireOwner(locals);
	const id = tagId(params);
	const found = (await listTagUse(await getDb(), ownerId)).find((t) => t.id === id);
	if (!found) error(404, 'Not found');
	return { tag: found };
};

export const actions: Actions = {
	/** A new name; its bills and expenses keep the tag. */
	rename: async ({ params, request, locals, cookies }) => {
		const ownerId = requireOwner(locals);
		const form = await readForm(request);
		const renamed = await renameTag(await getDb(), ownerId, tagId(params), form.name);
		if (renamed === null) error(404, 'Not found');
		if (!renamed.ok) {
			return fail(400, { value: String(form.name ?? ''), problem: renamed.problem });
		}
		setFlash(cookies, 'tag-renamed');
		redirect(303, '/settings/tags');
	},

	/** Removes it; its bills and expenses stay, untagged. */
	remove: async ({ params, locals, cookies }) => {
		const ownerId = requireOwner(locals);
		if (!(await removeTag(await getDb(), ownerId, tagId(params)))) error(404, 'Not found');
		setFlash(cookies, 'tag-removed');
		redirect(303, '/settings/tags');
	}
};
