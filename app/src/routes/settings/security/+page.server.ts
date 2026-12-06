import { eq } from 'drizzle-orm';
import { fail, redirect, type RequestEvent } from '@sveltejs/kit';
import {
	clearSessionCookie,
	clientKey,
	currentSessionId,
	readSessionToken
} from '#lib/server/auth/cookie.ts';
import {
	confirmBoxData,
	confirmRefusedAt,
	confirmReturn,
	type ConfirmProblemCode
} from '#lib/server/auth/confirmBox.ts';
import { failureBrake, waitForBrakes } from '#lib/server/auth/failureBrake.ts';
import { normaliseEmail } from '#lib/server/auth/email.ts';
import { rememberedEmail, rememberEmail } from '#lib/server/auth/rememberedEmail.ts';
import {
	chargeEmailChange,
	EMAIL_CHANGE_LIMIT,
	getOwnerEmail,
	setOwnerEmail
} from '#lib/server/auth/ownerEmail.ts';
import { accountKeyOf } from '#lib/server/auth/signInLookup.ts';
import { newRecoveryCodes } from '#lib/server/auth/oneTimeSlot.ts';
import {
	hasPassword,
	PasswordBusyError,
	passwordUnchanged,
	verifyOwnerPassword
} from '#lib/server/auth/password.ts';
import { disconnectGoogle } from '#lib/server/auth/google/accounts.ts';
import { googleConfig } from '#lib/server/auth/google/config.ts';
import { listPasskeys, removePasskeyUnlessLast, renamePasskey } from '#lib/server/auth/passkeys.ts';
import {
	regenerateRecoveryCodes,
	unusedRecoveryCodeCount,
	RECOVERY_CODE_COUNT
} from '#lib/server/auth/recovery.ts';
import { beginSignInAttempt, PASSWORD_CHANGED, TOO_MANY } from '#lib/server/auth/signInAttempt.ts';
import {
	deleteAllSessions,
	deleteOtherSessions,
	deleteSession,
	sessionExists
} from '#lib/server/auth/session.ts';
import { STEP_UP_MESSAGE, stepUps } from '#lib/server/auth/stepUp.ts';
import { stepUpAllows } from '#lib/server/auth/stepUpGate.ts';
import { getDb } from '#lib/server/db/index.ts';
import { owner } from '#lib/server/db/schema.ts';
import { setFlash } from '#lib/server/flash.ts';
import { log } from '#lib/server/log.ts';
import { eraseBudget, SessionEndedError } from '#lib/server/money/erase.ts';
import type { Actions, PageServerLoad } from './$types';

/** Typed out to start over, so a stray tap can never delete the budget. */
const ERASE_WORD = 'DELETE';

/** The guard has already turned away anyone without a session; this is the second lock. */
function requireOwner(locals: App.Locals): number {
	if (locals.ownerId === null) redirect(303, '/signin');
	return locals.ownerId;
}

/**
 * Checks the typed password for a signed-in person, as the sign-in page does: one of the address's
 * few places, the brakes (a delay, never a refusal for the account), then the hash. A right one marks
 * this session as confirmed for 5 minutes.
 */
async function confirmPassword(
	event: RequestEvent,
	ownerId: number,
	sessionId: string,
	password: unknown
): Promise<
	{ ok: true } | { ok: false; status: number; message: string; code: ConfirmProblemCode }
> {
	const db = await getDb();
	const accountKey = accountKeyOf(await getOwnerEmail(db, ownerId));
	const attempt = await beginSignInAttempt(db, clientKey(event), accountKey);
	if (!attempt.ok) {
		return attempt.reason === 'busy'
			? { ok: false, status: 503, message: new PasswordBusyError().message, code: 'busy' }
			: { ok: false, status: 429, message: TOO_MANY, code: 'many' };
	}
	let success = false;
	try {
		await waitForBrakes(db, accountKey, { site: failureBrake });
		let check;
		try {
			check = await verifyOwnerPassword(db, ownerId, password);
		} catch (error) {
			if (error instanceof PasswordBusyError) {
				return { ok: false, status: 503, message: error.message, code: 'busy' };
			}
			throw error;
		}
		if (!check.ok) {
			await failureBrake.recordFailure(db);
			return { ok: false, status: 400, message: 'That password is not right.', code: 'wrong' };
		}
		// The password, or this very session, may have been replaced while the check waited its turn.
		if (
			!(await passwordUnchanged(db, ownerId, check.hash)) ||
			!(await sessionExists(db, sessionId))
		) {
			await failureBrake.recordFailure(db);
			return { ok: false, status: 400, message: PASSWORD_CHANGED, code: 'changed' };
		}
		await stepUps.markAssertion(db, sessionId);
		success = true;
		return { ok: true };
	} finally {
		await attempt.done(success);
	}
}

/** Whether the account has a Google account connected. Never returns the account number itself. */
async function hasGoogle(db: Awaited<ReturnType<typeof getDb>>, ownerId: number): Promise<boolean> {
	const [row] = await db.select({ sub: owner.googleSub }).from(owner).where(eq(owner.id, ownerId));
	return !!row?.sub;
}

const day = (iso: string | null) => (iso ? iso.slice(0, 10) : null);

export const load: PageServerLoad = async ({ locals, cookies, url, setHeaders }) => {
	const ownerId = requireOwner(locals);
	const db = await getDb();
	const sessionId = currentSessionId(cookies, url);
	const token = readSessionToken(cookies, url);
	// Left by `regenerate` for this one read. Taking it empties the slot, so a reload shows none.
	const newCodes = token ? ((await newRecoveryCodes.take(db, token)) ?? null) : null;
	// Plain-text secrets: never let a browser or a proxy keep this page.
	if (newCodes) setHeaders({ 'cache-control': 'no-store' });
	const googleOn = googleConfig() !== null;
	return {
		// What the "Confirm it is you" box needs (it can be dropped into any page).
		confirmBox: await confirmBoxData(db, ownerId, url),
		newCodes,
		// Null while Google sign-in is off: the page shows nothing about it (ADR-0028).
		google: googleOn
			? {
					connected: await hasGoogle(db, ownerId),
					// Connecting adds a way in, so it needs a fresh confirmation first.
					canConnect: await stepUpAllows(db, cookies, url, 'connect-google')
				}
			: null,
		hasPassword: await hasPassword(db, ownerId),
		// The address they sign in with, or null until they add one. Shown only to them.
		email: await getOwnerEmail(db, ownerId),
		// Whether a fresh confirmation (password or passkey) is on record, and whether adding a device
		// is allowed (also true for 10 minutes after a recovery-code sign-in, the way back in).
		confirmed: sessionId ? await stepUps.hasAssertion(db, sessionId) : false,
		// How long that confirmation has left, so the page never claims more than it has. A Google
		// confirmation is the shorter, weaker one (ADR-0028).
		confirmedMsLeft: sessionId ? await stepUps.remainingMs(db, sessionId) : 0,
		canAdd: await stepUpAllows(db, cookies, url, 'add-passkey'),
		passkeys: (await listPasskeys(db, ownerId)).map((p) => ({
			id: p.id,
			nickname: p.nickname ?? 'This device',
			addedOn: day(p.createdAt) as string,
			lastUsedOn: day(p.lastUsedAt)
		})),
		unusedCodes: await unusedRecoveryCodeCount(db, ownerId),
		totalCodes: RECOVERY_CODE_COUNT
	};
};

export const actions: Actions = {
	rename: async ({ locals, request }) => {
		const ownerId = requireOwner(locals);
		const form = await request.formData();
		await renamePasskey(await getDb(), ownerId, String(form.get('id') ?? ''), form.get('nickname'));
		return { done: 'rename' as const };
	},

	/**
	 * Confirms it is the owner with the password, for 5 minutes (the same as a device confirmation).
	 * Wrong passwords count against the address and the account, like on the sign-in page.
	 */
	confirm: async (event) => {
		const ownerId = requireOwner(event.locals);
		const sessionId = currentSessionId(event.cookies, event.url);
		if (!sessionId) redirect(303, '/signin');
		const form = await event.request.formData();
		const result = await confirmPassword(event, ownerId, sessionId, form.get('password'));
		// A box on another page asks to come back to it. Only a same-site path is ever followed.
		const returnTo = confirmReturn(form.get('next'));
		if (!result.ok) {
			// A script (use:enhance) shows the reason inside the box; without one the page comes back
			// with the box open and the reason in the address as a short code.
			if (returnTo !== null && !event.request.headers.has('x-sveltekit-action')) {
				redirect(303, confirmRefusedAt(returnTo, result.code));
			}
			return fail(result.status, { message: result.message });
		}
		if (returnTo !== null) redirect(303, returnTo);
		return { done: 'confirm' as const };
	},

	/**
	 * Adds or changes the email the person signs in with. It hands over the account, so it needs the
	 * current password typed here, or a confirmation made in the last 5 minutes (a password or device).
	 * The address is checked first, so a bad one costs no password guess.
	 */
	setEmail: async (event) => {
		const ownerId = requireOwner(event.locals);
		const sessionId = currentSessionId(event.cookies, event.url);
		if (!sessionId) redirect(303, '/signin');
		const db = await getDb();
		const form = await event.request.formData();
		const typedEmail = String(form.get('email') ?? '');
		const checked = normaliseEmail(form.get('email'));
		if (!checked.ok)
			return fail(400, { emailMessage: checked.message, typedEmail, emailField: 'email' as const });

		if (!(await stepUps.hasAssertion(db, sessionId))) {
			const typed = form.get('password');
			if (typeof typed !== 'string' || typed === '') {
				return fail(403, {
					emailMessage: 'Type your password to confirm it is you.',
					typedEmail,
					emailField: 'password' as const
				});
			}
			const result = await confirmPassword(event, ownerId, sessionId, typed);
			if (!result.ok)
				return fail(result.status, {
					emailMessage: result.message,
					typedEmail,
					emailField: 'password' as const
				});
		}
		// After the password, before the lookup, and never given back: "taken" costs a try too.
		if (!(await chargeEmailChange(db, ownerId, clientKey(event)))) {
			return fail(429, {
				emailMessage: EMAIL_CHANGE_LIMIT,
				typedEmail,
				emailField: 'email' as const
			});
		}
		const saved = await setOwnerEmail(db, ownerId, checked.email);
		if (!saved.ok)
			return fail(400, { emailMessage: saved.message, typedEmail, emailField: 'email' as const });
		// This device was remembering the old email: keep it in step, so the next sign-in page does not show
		// an email that no longer works. Only when it was remembering one, so a device that was told to
		// forget (the pencil) is not made to remember again.
		if (rememberedEmail(event.cookies, event.url) !== null) {
			rememberEmail(event.cookies, event.url, saved.email);
		}
		return { done: 'email' as const };
	},

	/** Needs a confirmation within the last 5 minutes. Any device may go, but not the last one while there is no password. */
	remove: async ({ locals, request, cookies, url }) => {
		const ownerId = requireOwner(locals);
		const db = await getDb();
		if (!(await stepUpAllows(db, cookies, url, 'remove-passkey'))) {
			return fail(403, { message: STEP_UP_MESSAGE });
		}
		const form = await request.formData();
		const result = await removePasskeyUnlessLast(
			db,
			ownerId,
			String(form.get('id') ?? ''),
			googleConfig() !== null
		);
		if (result === 'needs-password') {
			return fail(409, {
				message:
					'Set a password first. This is your only way in, and removing it would lock you out.'
			});
		}
		return { done: 'remove' as const };
	},

	/**
	 * Disconnects Google. Needs a confirmation, and never removes the last way in: a password or a
	 * device must remain. Off, there is nothing to disconnect.
	 */
	disconnectGoogle: async ({ locals, cookies, url }) => {
		const ownerId = requireOwner(locals);
		if (googleConfig() === null) {
			return fail(404, { googleMessage: 'Google sign-in is not available.' });
		}
		const db = await getDb();
		if (!(await stepUpAllows(db, cookies, url, 'disconnect-google'))) {
			return fail(403, { googleMessage: STEP_UP_MESSAGE });
		}
		const sessionId = currentSessionId(cookies, url);
		if (!sessionId) redirect(303, '/signin');
		// Ends every other device's session in the same step, as changing the password does.
		const result = await disconnectGoogle(db, ownerId, sessionId);
		if (result === 'last-way-in') {
			return fail(409, {
				googleMessage: 'Add a password or a device first, so you can still sign in.'
			});
		}
		if (result === 'not-connected') {
			return fail(400, { googleMessage: 'Google is not connected.' });
		}
		return { done: 'disconnectGoogle' as const, signedOutElsewhere: true as const };
	},

	/**
	 * Needs a confirmation within the last 5 minutes. The old codes stop working at once.
	 * The new ones are shown after a redirect, once: if this answered with the codes directly, a
	 * reload would re-send the form and replace them again.
	 */
	regenerate: async ({ locals, cookies, url, setHeaders }) => {
		const ownerId = requireOwner(locals);
		const sessionId = currentSessionId(cookies, url);
		const token = readSessionToken(cookies, url);
		const db = await getDb();
		if (!sessionId || !token || !(await stepUpAllows(db, cookies, url, 'regenerate-codes'))) {
			return fail(403, { message: STEP_UP_MESSAGE });
		}
		await regenerateRecoveryCodes(db, ownerId, new Date(), token);
		setHeaders({ 'cache-control': 'no-store' });
		redirect(303, '/settings/security');
	},

	/**
	 * Start over: deletes the budget and goes back to first-run setup; signing in is untouched (see
	 * erase.ts). Needs a confirmation within the last 5 minutes, and the word typed out, because there
	 * is no undo. The confirmation is checked before the form is read, and again just before the
	 * delete: a slow upload must not outlast a sign-out or the 5 minutes.
	 */
	erase: async ({ locals, request, cookies, url }) => {
		const ownerId = requireOwner(locals);
		const confirmed = async () => {
			const sessionId = currentSessionId(cookies, url);
			return (
				sessionId !== null &&
				(await sessionExists(await getDb(), sessionId)) &&
				stepUpAllows(await getDb(), cookies, url, 'erase-data')
			);
		};
		if (!(await confirmed())) return fail(403, { erase: STEP_UP_MESSAGE });
		const form = await request.formData();
		if (
			String(form.get('confirm') ?? '')
				.trim()
				.toUpperCase() !== ERASE_WORD
		) {
			return fail(400, {
				erase: `Type ${ERASE_WORD} to delete your budget. Nothing was deleted.`,
				field: 'confirm' as const
			});
		}
		// This answer can go stale while the delete waits for the owner lock, so the delete checks the
		// session again itself, inside its transaction, and refuses if it is gone.
		if (!(await confirmed())) return fail(403, { erase: STEP_UP_MESSAGE });
		let erased;
		try {
			erased = await eraseBudget(
				await getDb(),
				ownerId,
				currentSessionId(cookies, url) ?? undefined
			);
		} catch (error) {
			if (error instanceof SessionEndedError) return fail(403, { erase: STEP_UP_MESSAGE });
			throw error;
		}
		// The moment it happened: the only way back is a backup restored to just before it.
		log({ level: 'info', msg: 'budget erased by the owner', ...erased });
		setFlash(cookies, 'data-erased');
		redirect(303, '/setup');
	},

	signout: async ({ locals, cookies, url }) => {
		requireOwner(locals);
		const token = readSessionToken(cookies, url);
		if (token) await deleteSession(await getDb(), token);
		const sessionId = currentSessionId(cookies, url);
		if (sessionId) await stepUps.forget(await getDb(), sessionId);
		clearSessionCookie(cookies, url);
		redirect(303, '/signin');
	},

	/** Ends every other device's session and keeps this one. */
	signoutOthers: async ({ locals, cookies, url }) => {
		const ownerId = requireOwner(locals);
		const sessionId = currentSessionId(cookies, url);
		if (!sessionId) redirect(303, '/signin');
		const ended = await deleteOtherSessions(await getDb(), ownerId, sessionId);
		return { done: 'signoutOthers' as const, ended: ended.length };
	},

	signoutEverywhere: async ({ locals, cookies, url }) => {
		const ownerId = requireOwner(locals);
		await deleteAllSessions(await getDb(), ownerId);
		clearSessionCookie(cookies, url);
		redirect(303, '/signin');
	}
};
