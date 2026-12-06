import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
	expect,
	type Browser,
	type BrowserContext,
	type CDPSession,
	type Page
} from '@playwright/test';

/*
 * The owner is registered once, by tests/auth.setup.ts, against the run's one in-memory database.
 * It leaves the session (storageState), the recovery codes and the passkey's credential here, for
 * the tests that need to sign in again. The password is a constant: it must not contain the setup code.
 */

const DIR = join(import.meta.dirname, '../../test-results/.auth');
export const AUTH_STATE = join(DIR, 'owner-state.json');
const OWNER_FILE = join(DIR, 'owner.json');

/** OWNER_SETUP_CODE for the test server (playwright.config.ts): production builds require it for the first owner. */
export const SETUP_CODE = 'e2e-setup-code';

/** The owner's password in every test; tests that change it change it back (or run last). */
export const OWNER_PASSWORD = 'correct horse battery staple 41';
/** The owner's email, given at the first registration: every account has one (2026-11-16). */
export const OWNER_EMAIL = 'first.owner@example.test';
export const NEW_PASSWORD = 'a different long passphrase 77';

/**
 * The email step of /signin (ADR-0030), once the page has hydrated: types the email and presses
 * Continue. A device that remembers an email opens at its password instead; then, unless it is this
 * email, the pencil ("Change email") starts over first. It returns when the next step is on the page: the password
 * for an account, the new password for none, or an alert (a refusal).
 */
export async function submitEmail(page: Page, email: string, path: string | null = '/signin') {
	// A null path means the page is already open.
	if (path !== null) await page.goto(path);
	await page.waitForLoadState('networkidle');
	const notYou = page.getByRole('button', { name: 'Change email' });
	const next = page.getByRole('button', { name: 'Continue', exact: true });
	await notYou.or(next).first().waitFor();
	const box = page.getByLabel('Email', { exact: true });
	if (await notYou.isVisible()) {
		if ((await box.inputValue()) === email.trim().toLowerCase()) return;
		await notYou.click();
		await next.waitFor();
		await page.waitForLoadState('networkidle');
	}
	await box.fill(email);
	await next.click();
	await page
		.getByLabel('Password', { exact: true })
		.or(page.getByLabel('New password', { exact: true }))
		.or(page.getByRole('alert'))
		.first()
		.waitFor();
}

/** Goes through the email step to the password step of an account that exists. */
export async function openPasswordStep(
	page: Page,
	email = OWNER_EMAIL,
	path: string | null = '/signin'
) {
	await submitEmail(page, email, path);
	await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
}

/**
 * Signs in on the sign-in page with an email and a password, through the two steps. It types only once
 * the page has hydrated: on a busy machine WebKit's first tap could otherwise race the page's own
 * start-up and the post's answer.
 *
 * Then it waits for the answer: either the page moves on, or a refusal is announced (role="alert").
 * Signed in, the page goes on with location.replace(), and the page it lands on is let finish
 * loading, so a caller's next page.goto never starts while it is still loading (WebKit reports that
 * one as interrupted).
 */
export async function signInWithPassword(
	page: Page,
	password = OWNER_PASSWORD,
	email = OWNER_EMAIL
) {
	await openPasswordStep(page, email);
	await page.getByLabel('Password', { exact: true }).fill(password);
	await page.getByRole('button', { name: 'Sign in', exact: true }).click();
	await expect
		.poll(
			async () =>
				new URL(page.url()).pathname !== '/signin' || (await page.getByRole('alert').count()) > 0,
			{ timeout: 15_000 }
		)
		.toBe(true);
	await page.waitForLoadState('networkidle');
}

/** Signed out, a private page sends the visitor to sign in. (The home page is public: it shows the landing.) */
export async function expectSignedOut(page: Page) {
	await page.goto('/schedule');
	await expect(page).toHaveURL(/\/signin\?next=%2Fschedule$/);
}

/**
 * The password project presents its own client address, so its few failed sign-ins do not add to the
 * per-IP count the other projects share (the test server reads it from x-forwarded-for).
 */
export const PASSWORD_PROJECT_HEADERS = {
	'x-forwarded-proto': 'http',
	'x-forwarded-for': '203.0.113.50'
};

/**
 * The three read-only projects run in parallel on one server. Sign-in attempts are charged to the
 * client address when they ENTER (and each address may have only two in flight), so each project
 * presents its own address, as three separate people would, rather than all sharing one.
 */
export const projectHeaders = (lastOctet: number) => ({
	'x-forwarded-proto': 'http',
	'x-forwarded-for': `203.0.113.${lastOctet}`
});

export const SIGNED_OUT = { cookies: [], origins: [] };

type Credential = Record<string, unknown>;
export type SavedOwner = { recoveryCodes: string[]; credentials: Credential[] };

export function saveOwner(owner: SavedOwner) {
	mkdirSync(dirname(OWNER_FILE), { recursive: true });
	writeFileSync(OWNER_FILE, JSON.stringify(owner, null, 2));
}

export const readOwner = (): SavedOwner => JSON.parse(readFileSync(OWNER_FILE, 'utf8'));

/**
 * A virtual authenticator that behaves like Face ID or Windows Hello: internal, with resident keys
 * and user verification. Chromium only: WebKit has no CDP, so passkey ceremonies are not run there.
 */
export async function addVirtualAuthenticator(context: BrowserContext, page: Page) {
	const cdp: CDPSession = await context.newCDPSession(page);
	await cdp.send('WebAuthn.enable');
	const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
		options: {
			protocol: 'ctap2',
			transport: 'internal',
			hasResidentKey: true,
			hasUserVerification: true,
			isUserVerified: true,
			automaticPresenceSimulation: true
		}
	});
	return {
		cdp,
		authenticatorId,
		async credentials(): Promise<Credential[]> {
			const { credentials } = await cdp.send('WebAuthn.getCredentials', { authenticatorId });
			return credentials as unknown as Credential[];
		},
		async restore(credentials: Credential[]) {
			for (const credential of credentials) {
				await cdp.send('WebAuthn.addCredential', {
					authenticatorId,
					credential: credential as never
				});
			}
		}
	};
}

/** A browser context with no session, holding the given passkey credentials on a new device. */
export async function newDevice(browser: Browser, baseURL: string, credentials: Credential[]) {
	const context = await browser.newContext({
		serviceWorkers: 'block',
		baseURL,
		storageState: SIGNED_OUT
	});
	const page = await context.newPage();
	const authenticator = await addVirtualAuthenticator(context, page);
	await authenticator.restore(credentials);
	return { context, page, authenticator };
}
