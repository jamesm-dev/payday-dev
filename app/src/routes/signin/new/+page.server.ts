import { redirect } from '@sveltejs/kit';
import { readSessionToken } from '#lib/server/auth/cookie.ts';
import { newRecoveryCodes } from '#lib/server/auth/oneTimeSlot.ts';
import { getDb } from '#lib/server/db/index.ts';
import type { PageServerLoad } from './$types';

/*
 * One door (ADR-0030): a visitor with no session is sent to /signin, which starts with the email and
 * makes the account there. What stays is the page a Google newcomer lands on, signed in, with their
 * recovery codes waiting in a one-time slot (ADR-0028).
 */
export const load: PageServerLoad = async ({ locals, request, setHeaders, cookies, url }) => {
	if (locals.ownerId === null) redirect(303, '/signin');
	// Never kept by the browser, so Back and reload ask the server again.
	if (request.method === 'GET') setHeaders({ 'cache-control': 'no-store' });
	// Taking the codes empties the slot: a reload shows nothing and moves on.
	const token = readSessionToken(cookies, url);
	const codes = token ? await newRecoveryCodes.take(await getDb(), token) : undefined;
	if (!codes) redirect(303, '/');
	return { codes };
};
