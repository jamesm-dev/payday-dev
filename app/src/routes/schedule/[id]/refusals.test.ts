/*
 * TSK-817dfa A move, a skip, an Undo or an edit that parts or a whole early mark stand against is
 * refused in plain words on the schedule page, and the page never says "saved", "undone" or
 * "skipped" for it (no flash is set, nothing redirects). Rent (id 2) is the payment, its next one
 * paid early in part or whole. The actions use the real clock, so the household is seeded for it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays, type CalDate } from '#lib/domain/dates.ts';
import { minor } from '#lib/domain/money.ts';
import { expand } from '#lib/domain/schedule.ts';
import { owner } from '#lib/server/db/schema.ts';
import { freshDb } from '#lib/server/db/testing.ts';
import { seedHousehold } from '#lib/server/money/seed.ts';
import {
	addPaidPart,
	EDIT_REFUSED_EARLY,
	END_REFUSED_EARLY,
	getItem,
	MOVE_REFUSED_EARLY,
	MOVE_REFUSED_PART,
	ownerToday,
	getOwner,
	setBalance,
	setOverride,
	setPaidMark,
	SKIP_REFUSED_PART
} from '#lib/server/money/store.ts';

let current: Awaited<ReturnType<typeof freshDb>>;
vi.mock('#lib/server/db/index.ts', () => ({ getDb: async () => current }));
const { actions } = await import('./+page.server.ts');
// Saving an edit is the edit page's own form.
const { actions: editActions } = await import('./edit/+page.server.ts');

const RENT = 2;
const flashes: string[] = [];
const cookies = { set: (_name: string, value: string) => flashes.push(value) } as never;

async function submit(
	action: 'skip' | 'change' | 'undo' | 'save' | 'end',
	fields: Record<string, string>
): Promise<unknown> {
	const body = new FormData();
	for (const [k, v] of Object.entries(fields)) body.set(k, v);
	const request = new Request('http://x/', { method: 'POST', body });
	const handler = (action === 'save' ? editActions.default : actions[action]) as (
		event: unknown
	) => Promise<unknown>;
	try {
		return await handler({
			params: { id: String(RENT) },
			request,
			locals: { ownerId: 1 },
			cookies
		});
	} catch (thrown) {
		return thrown; // a redirect
	}
}

type Failure = { status: number; data: { problems: Record<string, string> } };
const failure = (r: unknown) => r as Failure;

let next: CalDate;
let today: CalDate;

beforeEach(async () => {
	flashes.length = 0;
	current = await freshDb();
	await current.insert(owner).values({ id: 1 });
	const now = new Date();
	await seedHousehold(current, { production: false, now, loans: false });
	today = ownerToday(await getOwner(current, 1), now);
	await setBalance(current, 1, minor(150000), today, now);
	const rent = (await getItem(current, 1, RENT))!;
	next = expand([rent], [], addDays(today, 1), addDays(today, 62))[0].date;
});

describe('TSK-817dfa the schedule page refuses a skip or an Undo while parts stand', () => {
	it('a skip while a part stands says so, and does not say skipped', async () => {
		await addPaidPart(
			current,
			1,
			{ itemId: RENT, originalDate: next, amount: minor(5000), shownLeft: minor(120000) },
			new Date()
		);
		const result = failure(await submit('skip', { originalDate: next }));
		expect(result.status).toBe(400);
		expect(result.data.problems.skip).toBe(SKIP_REFUSED_PART);
		expect(flashes).toEqual([]);
	});

	it('an Undo that would move a part-paid payment back is refused, not "undone"', async () => {
		const moved = addDays(next, 3);
		await setOverride(current, 1, RENT, { action: 'change', originalDate: next, date: moved });
		await addPaidPart(
			current,
			1,
			{ itemId: RENT, originalDate: next, amount: minor(5000), shownLeft: minor(120000) },
			new Date()
		);
		const result = failure(await submit('undo', { originalDate: next }));
		expect(result.status).toBe(400);
		expect(result.data.problems.undo).toBe(MOVE_REFUSED_PART);
		expect(flashes).toEqual([]);
	});
});

describe("TSK-cbf998 the schedule page refuses what would end an early mark's early status", () => {
	it('a move that ends an early mark\'s early status is refused, not "changed"', async () => {
		await setPaidMark(current, 1, RENT, next, true, new Date());
		const result = failure(
			await submit('change', { originalDate: next, date: today, amount: '1200.00' })
		);
		expect(result.status).toBe(400);
		expect(result.data.problems.skip).toBe(MOVE_REFUSED_EARLY);
		// What was typed comes back with the payment it was for, so the row can be refilled.
		const data = result.data as unknown as {
			originalDate: string;
			typed: { date: string; amount: string };
		};
		expect(data.originalDate).toBe(next);
		expect(data.typed).toEqual({ date: today, amount: '1200.00' });
		expect(flashes).toEqual([]);
	});

	it('an edit of how it repeats is refused while a payment is marked paid early, keeping what was typed', async () => {
		await setPaidMark(current, 1, RENT, next, true, new Date());
		// Rent falls on the 1st; the 15th takes that payment out of the schedule.
		const result = failure(
			await submit('save', {
				name: 'Rent',
				amount: '1200.00',
				repeat: 'monthly',
				day: '15',
				group: 'X',
				optional: ''
			})
		);
		expect(result.status).toBe(400);
		expect(result.data.problems.repeat).toBe(EDIT_REFUSED_EARLY);
		expect((result as unknown as { data: { values: { name: string } } }).data.values.name).toBe(
			'Rent'
		);
		expect(flashes).toEqual([]);
		// Nothing was saved: not the label, not the rule.
		const rent = (await getItem(current, 1, RENT))!;
		expect(rent.group).toBeUndefined();
		expect(rent.rule).toEqual({ kind: 'monthly', day: 1 });
	});

	it('ending the bill before a payment marked paid early is refused with the date to end on, keeping what was typed', async () => {
		await setPaidMark(current, 1, RENT, next, true, new Date());
		const typed = String(addDays(next, -1));
		const result = (await submit('end', { endsOn: typed })) as {
			status: number;
			data: { problems: Record<string, string>; typedEnd: string };
		};
		expect(result.status).toBe(400);
		expect(result.data.problems.endsOn).toBe(END_REFUSED_EARLY(next));
		expect(result.data.typedEnd).toBe(typed);
		expect(flashes).toEqual([]);
		expect((await getItem(current, 1, RENT))!.endsOn).toBeUndefined();
	});
});
