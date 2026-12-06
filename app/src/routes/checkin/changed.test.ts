/*
 * TSK-068ff0 The payday update never finishes on answers the plan has moved from under. The payments
 * action and the finish action both answer a change with a 409 on the payments step and the
 * words "Something changed since you answered. Check the payments again." (not a redirect that
 * hides it). Rent is 15,000.00 on the 25th; Nov 25 was left unpaid at Dec 1, so on Dec 10 there is
 * 15,000.00 - 7,500.00 early part = 7,500.00 held on a line of its own. The actions use the clock.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseCalDate as d } from '#lib/domain/dates.ts';
import { minor } from '#lib/domain/money.ts';
import { owner } from '#lib/server/db/schema.ts';
import { freshDb } from '#lib/server/db/testing.ts';
import {
	ANSWERS_CHANGED,
	CheckInError,
	acknowledgeSpending,
	finishCheckIn,
	getOpenCheckIn,
	saveBalanceStep,
	savePay,
	savePayments,
	startCheckIn
} from '#lib/server/money/checkin.ts';
import { carryLineKey } from '#lib/server/money/checkinForm.ts';
import { addItem, addPaidPart, setBalance } from '#lib/server/money/store.ts';

let current: Awaited<ReturnType<typeof freshDb>>;
vi.mock('#lib/server/db/index.ts', () => ({ getDb: async () => current }));
// The real savePayments, unless a test says the answers changed while it ran.
vi.mock('#lib/server/money/checkin.ts', async (real) => {
	const mod = await real<typeof import('#lib/server/money/checkin.ts')>();
	return { ...mod, savePayments: vi.fn(mod.savePayments) };
});
const { actions } = await import('./+page.server.ts');

const T1 = new Date('2026-12-01T12:00:00Z');
const DEC10 = new Date('2026-12-10T12:00:00Z');
const NOV25 = '2026-11-25';

async function submit(action: 'payments' | 'finish', fields: Record<string, string> = {}) {
	const body = new FormData();
	for (const [k, v] of Object.entries(fields)) body.set(k, v);
	const request = new Request('http://x/', { method: 'POST', body });
	const handler = actions[action] as (event: unknown) => Promise<unknown>;
	try {
		return await handler({ request, locals: { ownerId: 1 } });
	} catch (thrown) {
		return thrown; // a redirect
	}
}
type Failure = { status: number; data: { step: string; problems: Record<string, string> } };

let rent: number;
let held: string;

beforeEach(async () => {
	vi.useFakeTimers({ now: DEC10, toFake: ['Date'] });
	current = await freshDb();
	await current.insert(owner).values({ id: 1 });
	await addItem(current, 1, {
		kind: 'income',
		name: 'Pay',
		amount: minor(300000),
		rule: { kind: 'every14', anchor: d('2026-11-06') },
		startsOn: d('2026-09-01')
	});
	rent = Number(
		(
			await addItem(current, 1, {
				kind: 'bill',
				name: 'Rent',
				amount: minor(1500000),
				rule: { kind: 'monthly', day: 25 },
				startsOn: d('2026-09-25')
			})
		).id
	);
	await setBalance(current, 1, minor(5000000), d('2026-11-02'), new Date('2026-11-02T09:00:00Z'));
	await addPaidPart(
		current,
		1,
		{ itemId: rent, originalDate: d(NOV25), amount: minor(750000), shownLeft: minor(1500000) },
		new Date('2026-11-16T10:00:00Z')
	);
	// Update 1: Nov 25 is "not paid", so 7,500.00 is held from it.
	const first = await startCheckIn(current, 1, T1);
	await savePay(current, 1, first.id, { landed: false, amount: null });
	await saveBalanceStep(current, 1, first.id, T1, minor(4250000));
	await acknowledgeSpending(current, 1, first.id);
	await savePayments(current, 1, first.id, T1, new Map([[`${rent}|${NOV25}`, 'missed']]));
	await finishCheckIn(current, 1, first.id, T1);
	// Update 2 at its payments step.
	const row = await startCheckIn(current, 1, DEC10);
	await savePay(current, 1, row.id, { landed: false, amount: null });
	await saveBalanceStep(current, 1, row.id, DEC10, minor(4250000));
	await acknowledgeSpending(current, 1, row.id);
	held = carryLineKey({ itemId: String(rent), originalDate: NOV25 });
	return () => vi.useRealTimers();
});

describe('TSK-068ff0 a change under the person is a 409 with words, on both actions', () => {
	it('the payments action says so when the answers moved while it saved', async () => {
		const { savePayments: spy } = await import('#lib/server/money/checkin.ts');
		vi.mocked(spy).mockRejectedValueOnce(new CheckInError(ANSWERS_CHANGED));
		const result = (await submit('payments', { [`status:${held}`]: 'paid' })) as Failure;
		expect(result.status).toBe(409);
		expect(result.data).toMatchObject({ step: 'payments', problems: { changed: ANSWERS_CHANGED } });
	});

	it('the finish action says so when a part was added after answering, and clears the answer', async () => {
		expect(await submit('payments', { [`status:${held}`]: 'paid' })).toMatchObject({
			status: 303
		});
		// Another phone pays 2,500.00 of Dec 25, which pays the held 7,500.00 first: 5,000.00 is held.
		vi.setSystemTime(new Date('2026-12-10T13:45:00Z'));
		expect(
			(
				await addPaidPart(
					current,
					1,
					{
						itemId: rent,
						originalDate: d('2026-12-25'),
						amount: minor(250000),
						shownLeft: minor(2250000)
					},
					new Date('2026-12-10T13:00:00Z')
				)
			).ok
		).toBe(true);
		const result = (await submit('finish')) as Failure;
		expect(result.status).toBe(409);
		expect(result.data).toMatchObject({ step: 'payments', problems: { changed: ANSWERS_CHANGED } });
		// Nothing was finished, and the update is back at its payments.
		expect(await getOpenCheckIn(current, 1)).toMatchObject({
			currentStep: 'payments',
			finishedAt: null
		});
	});
});
