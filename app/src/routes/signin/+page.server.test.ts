import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '#lib/server/db/open.ts';
import { freshDb } from '#lib/server/db/testing.ts';
import { attemptCounter, owner } from '#lib/server/db/schema.ts';
import { hashPassword, setPasswordHash } from '#lib/server/auth/password.ts';
import { cookieJar, testEvent } from '#lib/server/auth/testEvent.ts';

const state = vi.hoisted(() => ({ db: null as unknown, google: false }));
vi.mock('$app/env', () => ({ dev: true }));
vi.mock('$app/env/private', () => ({
	OWNER_SETUP_CODE: 'e2e-setup-code',
	// Google is on only while a test says so (ADR-0028).
	get GOOGLE_CLIENT_ID() {
		return state.google ? 'cid' : '';
	},
	get GOOGLE_CLIENT_SECRET() {
		return state.google ? 'secret' : '';
	},
	GOOGLE_TEST_PROVIDER: ''
}));
vi.mock('#lib/server/db/index.ts', () => ({ getDb: () => state.db }));

const { actions, load } = await import('./+page.server.ts');
const signUpPage = await import('./new/+page.server.ts');

const FAST = { N: 2 ** 10, r: 8, p: 1 };
const FIRST = 'the first owner passphrase';
const ANA = 'ana has a long passphrase';

let db: Db;
let ip = 0;
const nextIp = () => `198.51.100.${++ip}`;

beforeEach(async () => {
	db = await freshDb();
	state.db = db;
	state.google = false;
	// The first owner, from before emails: no email. Then Ana, who signed up with one.
	const [first] = await db.insert(owner).values({}).returning({ id: owner.id });
	await setPasswordHash(db, first.id, await hashPassword(FIRST, FAST));
	const [ana] = await db
		.insert(owner)
		.values({ email: 'ana@example.com' })
		.returning({ id: owner.id });
	await setPasswordHash(db, ana.id, await hashPassword(ANA, FAST));
});

type Failed = { status: number; data: { message: string } };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const signIn = async (fields: Record<string, string>, address = nextIp()): Promise<any> => {
	const { cookies, jar } = cookieJar();
	try {
		const result = await actions.password(
			// eslint-disable-next-line @typescript-eslint/no-explicit-any
			testEvent({ fields, cookies, address }) as any
		);
		return { result, jar };
	} catch (error) {
		return { thrown: error as { status: number; location: string }, jar };
	}
};

describe('TSK-55c7a4 signing in with an email and a password', () => {
	it('signs a person in with their email (any case) and password', async () => {
		const { thrown, jar } = await signIn({
			email: ' Ana@Example.com ',
			password: ANA,
			next: '/plan'
		});
		expect(thrown).toMatchObject({ status: 303, location: '/plan' });
		expect(jar.get('session')).toBeTruthy();
	});

	it('TSK-be6817 TSK-37d755 a blank email is refused before anything is looked up, even for an owner without one', async () => {
		const { failureBrake } = await import('#lib/server/auth/failureBrake.ts');
		const before = await failureBrake.count(db);
		for (const fields of <Record<string, string>[]>[
			{ email: '', password: FIRST },
			{ email: '   ', password: FIRST },
			{ password: FIRST }
		]) {
			const blank = await signIn(fields);
			expect((blank.result as Failed).status).toBe(400);
			expect(blank.result.data).toMatchObject({ field: 'email', message: 'Enter your email.' });
			expect(blank.jar.size).toBe(0);
		}
		// Nothing was checked or counted: a blank field says nothing about any account.
		expect(await failureBrake.count(db)).toBe(before);
	});

	it('the owner without an email signs in once they have added one', async () => {
		await db.update(owner).set({ email: 'first@example.com' }).where(eq(owner.id, 1));
		const named = await signIn({ email: 'first@example.com', password: FIRST });
		expect(named.thrown).toMatchObject({ status: 303 });
	});

	it("refuses one person's email with another's password, and an unknown email, in the same words", async () => {
		const wrongPassword = await signIn({ email: 'ana@example.com', password: FIRST });
		const unknownEmail = await signIn({ email: 'nobody@example.com', password: ANA });
		const notAnEmail = await signIn({ email: 'not an email', password: ANA });
		for (const attempt of [wrongPassword, unknownEmail, notAnEmail]) {
			expect(attempt.result.status).toBe(400);
			expect(attempt.jar.size).toBe(0);
		}
		const words = wrongPassword.result.data.message as string;
		expect(unknownEmail.result.data.message).toBe(words);
		expect(notAnEmail.result.data.message).toBe(words);
		expect(words).toBe('That email or password is not right. Check both, then try again.');
	});

	it('does the same work for an unknown email as for a real one: both count a failure', async () => {
		const { failureBrake } = await import('#lib/server/auth/failureBrake.ts');
		const before = await failureBrake.count(db);
		await signIn({ email: 'ana@example.com', password: 'wrong wrong wrong' });
		await signIn({ email: 'nobody@example.com', password: 'wrong wrong wrong' });
		expect(await failureBrake.count(db)).toBe(before + 2);
	});

	it('TSK-8fcc17 one person typing wrong on a shared address does not stop another', async () => {
		const shared = nextIp();
		for (let i = 0; i < 3; i++) {
			await signIn({ email: 'ana@example.com', password: 'wrong wrong wrong' }, shared);
		}
		await db.update(owner).set({ email: 'first@example.com' }).where(eq(owner.id, 1));
		const first = await signIn({ email: 'first@example.com', password: FIRST }, shared);
		expect(first.thrown).toMatchObject({ status: 303 });
	});

	it('keeps next inside the app, and sends it back with a refusal', async () => {
		const bad = await signIn({ email: 'ana@example.com', password: ANA, next: '//evil.example' });
		expect(bad.thrown).toMatchObject({ status: 303, location: '/' });
		const refused = await signIn({
			email: 'ana@example.com',
			password: 'wrong wrong wrong',
			next: '/plan'
		});
		expect(refused.result.data).toMatchObject({ next: '/plan', email: 'ana@example.com' });
	});
});

type Loaded = { google: { path: string } | null; remembered: string | null; next: string };
const loadSignIn = (ownerId: number | null = null, cookies = cookieJar().cookies) =>
	load({
		...testEvent({ ownerId, cookies }),
		url: new URL('http://localhost/signin')
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
	} as any) as Promise<Loaded>;
const loadSignUp = (cookies = cookieJar().cookies, ownerId: number | null = null) =>
	signUpPage.load({
		...testEvent({ ownerId, cookies }),
		url: new URL('http://localhost/signin/new')
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
	} as any) as Promise<{ codes: string[] }>;

describe('5c19e2 the Google button is invisible while Google is off', () => {
	it('offers nothing on the sign-in page', async () => {
		expect((await loadSignIn()).google).toBeNull();
	});
});

describe('d24c97 the Google button, while Google is on', () => {
	it('shows on sign-in once there are accounts', async () => {
		state.google = true;
		expect((await loadSignIn()).google).toEqual({ path: '/signin/google' });
	});

	it('is hidden on sign-in while nobody has an account', async () => {
		state.google = true;
		await db.delete(owner);
		expect((await loadSignIn()).google).toBeNull();
	});

	it('shows the new codes once on the sign-up page, and a reload moves on', async () => {
		const p = cookieJar();
		const [row] = await db
			.insert(owner)
			.values({ email: 'new@example.com' })
			.returning({ id: owner.id });
		const { startSession } = await import('#lib/server/auth/cookie.ts');
		const { newRecoveryCodes } = await import('#lib/server/auth/oneTimeSlot.ts');
		await startSession(db, testEvent({ cookies: p.cookies }), row.id, 'google');
		await newRecoveryCodes.put(db, p.jar.get('session')!, ['AAAA-BBBB-CCCC-DDDD']);
		const first = await loadSignUp(p.cookies, row.id);
		expect(first.codes).toEqual(['AAAA-BBBB-CCCC-DDDD']);
		await expect(loadSignUp(p.cookies, row.id)).rejects.toMatchObject({
			status: 303,
			location: '/'
		});
	});
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Answer = any;
const call = async (
	action: 'email' | 'signup' | 'register' | 'forget' | 'recovery',
	fields: Record<string, string>,
	{ address = nextIp(), cookies = cookieJar() } = {}
): Promise<{
	result?: Answer;
	thrown?: { status: number; location: string };
	jar: Map<string, string>;
}> => {
	try {
		const result = await actions[action](
			// eslint-disable-next-line @typescript-eslint/no-explicit-any
			testEvent({ fields, cookies: cookies.cookies, address }) as any
		);
		return { result, jar: cookies.jar };
	} catch (error) {
		return { thrown: error as { status: number; location: string }, jar: cookies.jar };
	}
};
const counterRows = (scope: string) =>
	db.select().from(attemptCounter).where(eq(attemptCounter.scope, scope));
const NEW_PASSWORD = 'quiet harbour lantern 5127';
const fillSite = async () => {
	// 98 more people: with the first owner and Ana, the 100 the site holds.
	await db
		.insert(owner)
		.values(Array.from({ length: 98 }, (_, i) => ({ email: `person${i}@example.com` })));
};

describe('TSK-b04b9c the email step', () => {
	it('goes on to the password for an email with an account, in any case, and keeps next', async () => {
		const { result } = await call('email', { email: ' Ana@Example.com ', next: '/plan' });
		expect(result).toEqual({
			which: 'email',
			step: 'password',
			email: 'ana@example.com',
			next: '/plan'
		});
	});

	it('goes on to a new password for an email with no account', async () => {
		const { result } = await call('email', { email: 'nobody@example.com', next: '//evil.example' });
		expect(result).toEqual({ which: 'email', step: 'new', email: 'nobody@example.com', next: '/' });
	});

	it('goes on to a new password on a site with no accounts yet, which asks for the setup code', async () => {
		await db.delete(owner);
		const { result } = await call('email', { email: 'first@example.com' });
		expect(result).toMatchObject({ step: 'new', email: 'first@example.com' });
		expect((await loadSignIn()).google).toBeNull();
	});

	it('refuses a blank or malformed email in plain words, and counts nothing', async () => {
		const blank = await call('email', { email: '   ' });
		expect(blank.result.status).toBe(400);
		expect(blank.result.data).toMatchObject({ field: 'email', message: 'Enter your email.' });
		for (const email of [
			'not an email',
			'a@',
			'@b.c',
			'a@b@c.d',
			`${'x'.repeat(260)}@example.com`
		]) {
			const bad = await call('email', { email });
			expect(bad.result.status, email).toBe(400);
			expect(bad.result.data.message, email).toMatch(/email/i);
			// What was typed comes back, for the page without JavaScript.
			expect(bad.result.data.email.length).toBeGreaterThan(0);
		}
		expect(await db.select().from(attemptCounter)).toEqual([]);
	});

	it('says at once that sign-up is full when the email has no account, but still lets an owner on', async () => {
		await fillSite();
		const stranger = await call('email', { email: 'nobody@example.com' });
		expect(stranger.result.status).toBe(403);
		expect(stranger.result.data).toMatchObject({ field: 'email' });
		expect(stranger.result.data.message).toContain('sign-up is full');
		const ana = await call('email', { email: 'ana@example.com' });
		expect(ana.result).toMatchObject({ step: 'password' });
	});

	it('is a plain form post: the answer carries what the page needs, and nothing is set on the device', async () => {
		const { result, jar } = await call('email', { email: 'ana@example.com' });
		expect(Object.keys(result).sort()).toEqual(['email', 'next', 'step', 'which']);
		expect(jar.size).toBe(0);
	});
});

describe('TSK-e90cc7 the email-check limit, and the password step says nothing new', () => {
	const hour = (address: string) =>
		counterRows('email-check-hour').then((r) => r.find((x) => x.key === address));

	it('charges one check to the address for every email answered', async () => {
		const address = nextIp();
		await call('email', { email: 'ana@example.com' }, { address });
		await call('email', { email: 'nobody@example.com' }, { address });
		expect((await hour(address))?.stamps).toHaveLength(2);
		expect(
			(await counterRows('email-check-recent')).find((r) => r.key === address)?.stamps
		).toHaveLength(2);
	});

	it('refuses past 30 checks in an hour, in plain words, and still answers other addresses', async () => {
		const address = nextIp();
		const later = Date.now() + 3_000_000;
		await db.insert(attemptCounter).values({
			scope: 'email-check-hour',
			key: address,
			stamps: Array.from({ length: 30 }, () => later),
			until: later
		});
		const refused = await call('email', { email: 'ana@example.com' }, { address });
		expect(refused.result.status).toBe(429);
		expect(refused.result.data.message).toContain('Please wait');
		expect(refused.result.data).not.toHaveProperty('step');
		const other = await call('email', { email: 'ana@example.com' });
		expect(other.result).toMatchObject({ step: 'password' });
	});

	it('gives the check back when it ends in a sign-in', async () => {
		const address = nextIp();
		await call('email', { email: 'ana@example.com' }, { address });
		expect((await hour(address))?.stamps).toHaveLength(1);
		const { thrown } = await signIn({ email: 'ana@example.com', password: ANA }, address);
		expect(thrown).toMatchObject({ status: 303 });
		expect((await hour(address))?.stamps).toHaveLength(0);
	});

	it('does not give a check back for a sign-in to a different account (check a stranger, sign in as me)', async () => {
		const address = nextIp();
		await db.insert(owner).values({ email: 'me@example.com' });
		const [me] = await db.select().from(owner).where(eq(owner.email, 'me@example.com'));
		await setPasswordHash(db, me.id, await hashPassword(ANA, FAST));
		await call('email', { email: 'ana@example.com' }, { address });
		const { thrown } = await signIn({ email: 'me@example.com', password: ANA }, address);
		expect(thrown).toMatchObject({ status: 303 });
		expect((await hour(address))?.stamps).toHaveLength(1);
	});

	it('keeps the check when the password is wrong', async () => {
		const address = nextIp();
		await call('email', { email: 'ana@example.com' }, { address });
		await signIn({ email: 'ana@example.com', password: 'wrong wrong wrong' }, address);
		expect((await hour(address))?.stamps).toHaveLength(1);
	});

	it('a password posted for an email with no account still gets the same words, and checks nothing itself', async () => {
		const address = nextIp();
		const unknown = await signIn({ email: 'nobody@example.com', password: ANA }, address);
		const wrong = await signIn({ email: 'ana@example.com', password: FIRST }, address);
		expect(unknown.result.data.message).toBe(wrong.result.data.message);
		expect(unknown.result.status).toBe(wrong.result.status);
		// The password step never touches the email-check limit.
		expect(await counterRows('email-check-hour')).toEqual([]);
		expect(await counterRows('email-check-recent')).toEqual([]);
	});
});

describe('TSK-87ef96 the new-password step', () => {
	it('makes the account by the same sign-up as ever: a session, recovery codes shown once, and the email check given back', async () => {
		const address = nextIp();
		await call('email', { email: 'new.person@example.com' }, { address });
		const { result, jar } = await call(
			'signup',
			{ email: 'New.Person@Example.com', password: NEW_PASSWORD, again: NEW_PASSWORD },
			{ address }
		);
		expect(result.which).toBe('signup');
		expect(result.recoveryCodes).toHaveLength(10);
		expect(jar.get('session')).toBeTruthy();
		expect(jar.get('payday-email')).toBe('new.person@example.com');
		const [row] = await db.select().from(owner).where(eq(owner.email, 'new.person@example.com'));
		expect(row).toBeTruthy();
		expect(
			(await counterRows('email-check-hour')).find((r) => r.key === address)?.stamps
		).toHaveLength(0);
	});

	it('says why not, and keeps what was typed but never the password', async () => {
		const short = await call('signup', {
			email: 'new@example.com',
			password: 'short',
			again: 'short'
		});
		expect(short.result.status).toBe(400);
		expect(short.result.data).toMatchObject({
			which: 'signup',
			field: 'password',
			email: 'new@example.com'
		});
		expect(JSON.stringify(short.result.data)).not.toContain('short"');
		const differ = await call('signup', {
			email: 'new@example.com',
			password: NEW_PASSWORD,
			again: NEW_PASSWORD + 'x'
		});
		expect(differ.result.data.message).toContain('not the same');
		expect(differ.jar.size).toBe(0);
	});

	it('refuses a taken email (a person who raced to it) and says so', async () => {
		const taken = await call('signup', {
			email: 'ana@example.com',
			password: NEW_PASSWORD,
			again: NEW_PASSWORD
		});
		expect(taken.result.status).toBe(409);
		expect(taken.result.data).toMatchObject({
			which: 'signup',
			reason: 'taken',
			email: 'ana@example.com'
		});
		expect(taken.jar.size).toBe(0);
	});

	it('refuses when the 100 accounts are taken', async () => {
		await fillSite();
		const full = await call('signup', {
			email: 'late@example.com',
			password: NEW_PASSWORD,
			again: NEW_PASSWORD
		});
		expect(full.result.status).toBe(403);
		expect(full.result.data).toMatchObject({ reason: 'full' });
		expect(full.jar.size).toBe(0);
	});

	it('keeps the sign-up limit of 3 an hour per address', async () => {
		const address = nextIp();
		for (let i = 0; i < 3; i++) {
			const made = await call(
				'signup',
				{ email: `n${i}@example.com`, password: NEW_PASSWORD, again: NEW_PASSWORD },
				{ address }
			);
			expect(made.result.recoveryCodes, String(i)).toBeTruthy();
		}
		const fourth = await call(
			'signup',
			{ email: 'n3@example.com', password: NEW_PASSWORD, again: NEW_PASSWORD },
			{ address }
		);
		expect(fourth.result.status).toBe(429);
	});

	it('on a site with no accounts, registers the first one with the setup code (development skips it)', async () => {
		await db.delete(owner);
		const closed = await call('signup', {
			email: 'first@example.com',
			password: NEW_PASSWORD,
			again: NEW_PASSWORD
		});
		expect(closed.result.data).toMatchObject({ reason: 'closed' });
		const { result, jar } = await call('register', {
			email: 'first@example.com',
			password: NEW_PASSWORD,
			again: NEW_PASSWORD,
			next: '/plan'
		});
		expect(result.recoveryCodes).toHaveLength(10);
		expect(jar.get('session')).toBeTruthy();
		expect(jar.get('payday-email')).toBe('first@example.com');
	});

	it('registration refuses once anyone has an account, and says what was typed', async () => {
		const { result } = await call('register', {
			email: 'late@example.com',
			password: NEW_PASSWORD,
			again: NEW_PASSWORD,
			next: '/plan'
		});
		expect(result.status).toBe(403);
		expect(result.data).toMatchObject({
			which: 'register',
			email: 'late@example.com',
			next: '/plan'
		});
	});
});

describe('TSK-c34f6f the remembered email', () => {
	it('is kept after a password sign-in, and read back by the sign-in page without any lookup', async () => {
		const { thrown, jar } = await signIn({ email: 'ana@example.com', password: ANA });
		expect(thrown).toMatchObject({ status: 303 });
		expect(jar.get('payday-email')).toBe('ana@example.com');

		const before = await db.select().from(attemptCounter);
		const { cookies } = cookieJar({ 'payday-email': 'ana@example.com' });
		expect((await loadSignIn(null, cookies)).remembered).toBe('ana@example.com');
		// Even an email nobody has: opening there asks the database nothing about it, so it is no way round the limit.
		const stranger = cookieJar({ 'payday-email': 'nobody@example.com' });
		expect((await loadSignIn(null, stranger.cookies)).remembered).toBe('nobody@example.com');
		expect(await db.select().from(attemptCounter)).toEqual(before);
	});

	it('is offered only when it is an email, and never on a site with no accounts', async () => {
		for (const bad of ['', 'junk', 'ANA@EXAMPLE.COM']) {
			const { cookies } = cookieJar({ 'payday-email': bad });
			expect((await loadSignIn(null, cookies)).remembered, bad).toBeNull();
		}
		expect((await loadSignIn()).remembered).toBeNull();
		await db.delete(owner);
		const { cookies } = cookieJar({ 'payday-email': 'ana@example.com' });
		expect((await loadSignIn(null, cookies)).remembered).toBeNull();
	});

	it('is kept after a passkey, a recovery code, Google and a registration too: every way in passes startSession', async () => {
		const { startSession } = await import('#lib/server/auth/cookie.ts');
		for (const method of ['passkey', 'recovery', 'google', 'registration', 'password'] as const) {
			const { cookies, jar } = cookieJar();
			await startSession(db, testEvent({ cookies }), 2, method);
			expect(jar.get('payday-email'), method).toBe('ana@example.com');
		}
	});

	it('is left alone for the first owner, who has no email yet', async () => {
		const { startSession } = await import('#lib/server/auth/cookie.ts');
		const { cookies, jar } = cookieJar({ 'payday-email': 'ana@example.com' });
		await startSession(db, testEvent({ cookies }), 1, 'passkey');
		expect(jar.get('session')).toBeTruthy();
		expect(jar.get('payday-email')).toBe('ana@example.com');
	});

	it('is kept after a recovery code on the page', async () => {
		const { insertRecoveryCodes } = await import('#lib/server/auth/recovery.ts');
		const [code] = await insertRecoveryCodes(db, 2);
		const { thrown, jar } = await call('recovery', { code, email: 'ana@example.com' });
		expect(thrown).toMatchObject({ status: 303 });
		expect(jar.get('payday-email')).toBe('ana@example.com');
	});

	it('the pencil forgets it and hands the same email back for the email step, keeping next', async () => {
		const cookies = cookieJar({ 'payday-email': 'ana@example.com' });
		const plain = await call('forget', { email: 'ana@example.com' }, { cookies });
		expect(plain.result).toEqual({ which: 'forget', email: 'ana@example.com', next: '/' });
		expect(cookies.jar.has('payday-email')).toBe(false);
		const withNext = await call('forget', { email: 'x@y.z', next: '/plan' });
		expect(withNext.result).toMatchObject({ email: 'x@y.z', next: '/plan' });
		const hostile = await call('forget', { next: '//evil.example' });
		expect(hostile.result).toMatchObject({ next: '/', email: '' });
	});

	it('a refused recovery code keeps the page at the password step for that email', async () => {
		const { result } = await call('recovery', {
			code: 'AAAA-AAAA-AAAA-AAAA',
			email: 'ana@example.com'
		});
		expect(result.status).toBe(400);
		expect(result.data).toMatchObject({ which: 'recovery', email: 'ana@example.com' });
	});
});

describe('TSK-ca957b one door', () => {
	it('/signin/new sends a visitor with no session to /signin', async () => {
		await expect(loadSignUp()).rejects.toMatchObject({ status: 303, location: '/signin' });
	});

	it('/signin/new has no sign-up form of its own any more', () => {
		expect(Object.keys(signUpPage)).not.toContain('actions');
	});
});
