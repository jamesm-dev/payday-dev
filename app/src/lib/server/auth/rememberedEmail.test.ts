import type { Cookies } from '@sveltejs/kit';
import { describe, expect, it } from 'vitest';
import {
	forgetEmail,
	rememberedEmail,
	rememberEmail,
	REMEMBERED_EMAIL_MAX_AGE_S
} from './rememberedEmail.ts';

/** Cookies that keep the options too, which the plain test jar throws away. */
function recordingCookies(initial: Record<string, string> = {}) {
	const jar = new Map(Object.entries(initial));
	const options = new Map<string, Record<string, unknown>>();
	const deleted: { name: string; options: unknown }[] = [];
	const cookies = {
		get: (name: string) => jar.get(name),
		set: (name: string, value: string, o: Record<string, unknown>) => {
			jar.set(name, value);
			options.set(name, o);
		},
		delete: (name: string, o: unknown) => {
			jar.delete(name);
			deleted.push({ name, options: o });
		}
	} as unknown as Cookies;
	return { cookies, jar, options, deleted };
}

const HTTPS = new URL('https://payday.example/signin');
const HTTP = new URL('http://localhost/signin');

describe('TSK-c34f6f the remembered email cookie', () => {
	it('is HttpOnly, SameSite=Lax, Path=/, one year, and Secure with the __Host- name over https', () => {
		const { cookies, jar, options } = recordingCookies();
		rememberEmail(cookies, HTTPS, 'ana@example.com');
		expect(jar.get('__Host-payday-email')).toBe('ana@example.com');
		expect(options.get('__Host-payday-email')).toEqual({
			path: '/',
			httpOnly: true,
			sameSite: 'lax',
			secure: true,
			maxAge: REMEMBERED_EMAIL_MAX_AGE_S
		});
		expect(REMEMBERED_EMAIL_MAX_AGE_S).toBe(365 * 24 * 60 * 60);
	});

	it('is a plain name, not Secure, over http (development and the test server)', () => {
		const { cookies, jar, options } = recordingCookies();
		rememberEmail(cookies, HTTP, 'ana@example.com');
		expect(jar.get('payday-email')).toBe('ana@example.com');
		expect(options.get('payday-email')).toMatchObject({ secure: false, httpOnly: true });
	});

	it('reads back only a well-formed email in its normal form, from the name this request would have', () => {
		const read = (value: string, url = HTTP) =>
			rememberedEmail(recordingCookies({ 'payday-email': value }).cookies, url);
		expect(read('ana@example.com')).toBe('ana@example.com');
		for (const bad of [
			'',
			'not an email',
			'ANA@Example.com',
			' ana@example.com',
			'a@b@c',
			'a\x00@b.c'
		]) {
			expect(read(bad), bad).toBeNull();
		}
		// An http-era cookie is not honoured over https.
		expect(read('ana@example.com', HTTPS)).toBeNull();
		expect(rememberedEmail(recordingCookies().cookies, HTTP)).toBeNull();
	});

	it('forgets with the same name and path it was set with', () => {
		const { cookies, jar, deleted } = recordingCookies({
			'__Host-payday-email': 'ana@example.com'
		});
		forgetEmail(cookies, HTTPS);
		expect(jar.size).toBe(0);
		expect(deleted).toEqual([
			{ name: '__Host-payday-email', options: { path: '/', secure: true } }
		]);
	});
});
