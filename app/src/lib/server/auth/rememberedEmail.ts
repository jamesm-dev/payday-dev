import type { Cookies } from '@sveltejs/kit';
import { normaliseEmail } from './email.ts';

/*
 * The email this device last signed in with (ADR-0030). It holds only the email, so `/signin` can open
 * at the password step. It proves nothing and is trusted for nothing but pre-filling: reading it looks
 * nothing up, and a wrong one fails like a wrong password.
 *
 * Named like the session cookie: over https `__Host-` makes a browser refuse it unless Secure and
 * Path=/ with no Domain; over plain http (development, the test server) the prefix cannot exist.
 */

export const REMEMBERED_EMAIL_COOKIE = 'payday-email';
export const SECURE_REMEMBERED_EMAIL_COOKIE = '__Host-payday-email';
/** One year. */
export const REMEMBERED_EMAIL_MAX_AGE_S = 365 * 24 * 60 * 60;

const isSecure = (url: URL) => url.protocol === 'https:';
export const rememberedEmailCookieName = (url: URL) =>
	isSecure(url) ? SECURE_REMEMBERED_EMAIL_COOKIE : REMEMBERED_EMAIL_COOKIE;

/** Keeps the email on this device. HttpOnly, so no script can read it. */
export function rememberEmail(cookies: Cookies, url: URL, email: string) {
	cookies.set(rememberedEmailCookieName(url), email, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: isSecure(url),
		maxAge: REMEMBERED_EMAIL_MAX_AGE_S
	});
}

/** The remembered email, or null when there is none or the value is not an email. No database. */
export function rememberedEmail(cookies: Cookies, url: URL): string | null {
	const raw = cookies.get(rememberedEmailCookieName(url));
	if (raw === undefined) return null;
	// No control characters: nothing this app wrote has any.
	// eslint-disable-next-line no-control-regex
	if (/[\x00-\x1f\x7f]/.test(raw)) return null;
	const checked = normaliseEmail(raw);
	// Only an address already in its normal form: anything else was not written by `rememberEmail`.
	return checked.ok && checked.email === raw ? raw : null;
}

export const forgetEmail = (cookies: Cookies, url: URL) =>
	cookies.delete(rememberedEmailCookieName(url), { path: '/', secure: isSecure(url) });
