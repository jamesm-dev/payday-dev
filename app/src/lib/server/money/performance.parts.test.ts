import { beforeAll, describe, expect, it } from 'vitest';
import { addDays, calDate, lastDayOfMonth, parseCalDate as d } from '#lib/domain/dates.ts';
import { minor } from '#lib/domain/money.ts';
import type { Db } from '#lib/server/db/open.ts';
import { freshDb } from '#lib/server/db/testing.ts';
import { checkIn, owner, paidPart, paymentConfirmation } from '#lib/server/db/schema.ts';
import { computeSafe } from './home.ts';
import { buildPlan } from './planView.ts';
import { addItem, saveRegion, setBalance, setSetupStep } from './store.ts';

// TSK-817dfa TSK-068ff0: five years of part payments and carried answers keep the number inside the
// SPECS.md budget (the same p95 the other performance tests hold).
const SERVER_P95_BUDGET_MS = 150;
const RUNS = 100;
const NOW = new Date('2026-10-31T12:00:00Z');
const TODAY = d('2026-10-31');
const FIVE_YEARS_AGO = d('2021-11-01');

describe(
	'TSK-817dfa TSK-068ff0 the home number stays fast with five years of parts and carried answers',
	{ timeout: 120_000 },
	() => {
		let db: Db;
		let partCount = 0;
		let answerCount = 0;

		beforeAll(async () => {
			db = await freshDb();
			await db.insert(owner).values({ id: 1 });
			await saveRegion(db, 1, 'USD', 'UTC');
			await setSetupStep(db, 1, null);
			await setBalance(db, 1, minor(250000), TODAY, NOW);
			await addItem(db, 1, {
				kind: 'income',
				name: 'Pay',
				amount: minor(185000),
				rule: { kind: 'every14', anchor: d('2021-11-05') },
				startsOn: FIVE_YEARS_AGO
			});
			const bills: { id: number; day: number }[] = [];
			for (let i = 0; i < 30; i++) {
				const day = 1 + (i % 28);
				const item = await addItem(db, 1, {
					kind: 'bill',
					name: `Monthly bill ${i + 1}`,
					amount: minor(15000 + i * 500),
					rule: { kind: 'monthly', day },
					startsOn: FIVE_YEARS_AGO
				});
				bills.push({ id: Number(item.id), day });
			}

			// Sixty months back: ten bills with a part paid five days before it was due, five more
			// answered at that month's payday update (not paid, paid part, paid) so they carry.
			for (let back = 0; back < 60; back++) {
				const index = 2026 * 12 + 9 - back;
				const y = Math.floor(index / 12);
				const m = (index % 12) + 1;
				const due = (day: number) => calDate(y, m, Math.min(day, lastDayOfMonth(y, m)));
				for (const bill of bills.slice(0, 10)) {
					const original = due(bill.day);
					if (original < FIVE_YEARS_AGO) continue;
					await db.insert(paidPart).values({
						itemId: bill.id,
						originalDate: original,
						amountMinor: 7500,
						markedAt: `${addDays(original, -5)}T10:00:00.000Z`
					});
					partCount++;
				}
				const answered = bills.slice(10, 15).filter((b) => due(b.day) >= FIVE_YEARS_AGO);
				if (answered.length === 0) continue;
				const finished = addDays(due(15), 1);
				const [row] = await db
					.insert(checkIn)
					.values({
						ownerId: 1,
						startedAt: `${finished}T09:00:00.000Z`,
						finishedAt: `${finished}T09:04:00.000Z`,
						durationSeconds: 240,
						currentStep: 'done',
						asOf: finished
					})
					.returning({ id: checkIn.id });
				for (const [n, bill] of answered.entries()) {
					const original = due(bill.day);
					const amount = 15000 + bills.indexOf(bill) * 500;
					const kind = (back + n) % 3;
					await db.insert(paymentConfirmation).values({
						checkInId: row.id,
						itemId: bill.id,
						originalDate: original,
						dueDate: original,
						amountMinor: amount,
						status: kind === 2 ? 'paid' : 'missed',
						paidMinor: kind === 1 ? 7500 : null,
						carries: true
					});
					answerCount++;
				}
			}
			// The owner's own example, ahead of today: a part paid early on an upcoming bill.
			await db.insert(paidPart).values({
				itemId: bills[0].id,
				originalDate: calDate(2026, 11, bills[0].day),
				amountMinor: 7500,
				markedAt: '2026-10-30T10:00:00.000Z'
			});
			partCount++;
		}, 120_000);

		it('computes the home number in at most 150 ms at p95 over 100 runs', async () => {
			const first = await computeSafe(db, 1, NOW);
			expect(first.state).toBe('ready');
			const times: number[] = [];
			for (let i = 0; i < RUNS; i++) {
				const start = performance.now();
				await computeSafe(db, 1, NOW);
				times.push(performance.now() - start);
			}
			times.sort((a, b) => a - b);
			const p95 = times[Math.ceil(RUNS * 0.95) - 1];
			console.log(
				`five-year parts home computation: p95 ${p95.toFixed(2)} ms (${partCount} parts, ${answerCount} carried answers)`
			);
			expect(p95).toBeLessThanOrEqual(SERVER_P95_BUDGET_MS);
		});

		it('builds the plan in at most 150 ms at p95 over 30 runs', async () => {
			const times: number[] = [];
			for (let i = 0; i < 30; i++) {
				const start = performance.now();
				const page = await buildPlan(db, 1, NOW);
				times.push(performance.now() - start);
				expect(page.state).toBe('ready');
			}
			times.sort((a, b) => a - b);
			const p95 = times[Math.ceil(30 * 0.95) - 1];
			console.log(`five-year parts plan: p95 ${p95.toFixed(2)} ms`);
			expect(p95).toBeLessThanOrEqual(SERVER_P95_BUDGET_MS);
		});
	}
);
