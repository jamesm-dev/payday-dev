/*
 * The paycheck list with parts and carried amounts (ADR-0034, TSK-89ee29), on the fixture household
 * (ids: pay 1, rent 2, phone 3, card 4). Now is Fri 2026-10-16 at noon, UTC, a payday. The list is
 * written as the owner writes it: whole units, no separators, "/" paid, "*" optional.
 *
 * The Oct 16 paycheck (pay 1850.00) covers the card minimum, 60.00 due Oct 28, and sets aside 20.77
 * for the car insurance and 17.14 for the water (2077 + 1714 = 3791 in minor units).
 *   Part: 25.00 paid early on the card. The list shows /25 and the 35.00 still to pay, so
 *     Total (this paycheck) = 20.77 + 17.14 + 35.00 = 72.91, Total (ALL) = 72.91 + 25.00 = 97.91 (the
 *     same as with nothing paid), Total (without the *OPTIONAL) = 97.91 (nothing is optional).
 *   Two parts, 25.00 then 15.00: /40 and 20.00 left: this paycheck 20.77 + 17.14 + 20.00 = 57.91.
 *   Parts that add up to 60.00: one /60 line, this paycheck 20.77 + 17.14 = 37.91.
 *   A whole mark after a 25.00 part pays the 35.00 left: one /60 line, this paycheck 37.91.
 *
 * The Nov 13 paycheck covers the phone bill, 45.00, due Nov 15. A payday update on Oct 16 answered
 * the Oct 15 phone bill "did not go out", so its 45.00 carries into Nov 15:
 *   Carry in: 45.00 + 45.00 = 90.00, "Phone (45 + 45 unpaid from Oct 15)".
 *   Carry in plus a part of 30.00 (it pays the carry first): 90.00 - 30.00 = 60.00 left, "left of 90,
 *     with 15 unpaid from Oct 15" (45 - 30 of the carry, since a part pays it first) and /30 above it.
 */
import { describe, expect, it } from 'vitest';
import { parseCalDate as d } from '#lib/domain/dates.ts';
import { minor } from '#lib/domain/money.ts';
import { paycheckList, type ListEntry } from '#lib/domain/paycheckList.ts';
import { checkIn, owner, paymentConfirmation } from '#lib/server/db/schema.ts';
import { freshDb } from '#lib/server/db/testing.ts';
import { docxFile, xmlText } from '#lib/server/export/docx.ts';
import { pdfFile, pdfString } from '#lib/server/export/pdf.ts';
import { expandTabs, textFile } from '#lib/server/export/text.ts';
import { buildPaycheckList } from './paycheckListView.ts';
import { buildPlan } from './planView.ts';
import { seedHousehold } from './seed.ts';
import { addPaidPart, setBalance, setPaidMark } from './store.ts';

const T0 = new Date('2026-10-16T12:00:00Z');
const PHONE = 3;
const CARD = 4;
const RULE = '---------------------';
const TOTAL_ALL = 'Total (ALL)';
const TOTAL_NOW = 'Total (this paycheck)';

async function household() {
	const db = await freshDb();
	await db.insert(owner).values({ id: 1 });
	await seedHousehold(db, { production: false, now: T0, loans: false });
	await setBalance(db, 1, minor(150000), d('2026-10-02'), new Date('2026-10-02T09:00:00Z'));
	return db;
}
type Db = Awaited<ReturnType<typeof household>>;

const part = (db: Db, itemId: number, originalDate: string, amount: number, shownLeft: number) =>
	addPaidPart(
		db,
		1,
		{ itemId, originalDate: d(originalDate), amount: minor(amount), shownLeft: minor(shownLeft) },
		T0
	);

/** A finished payday update that answered the phone bill due Oct 15 "did not go out", carrying it. */
async function phoneMissed(db: Db) {
	const [row] = await db
		.insert(checkIn)
		.values({
			ownerId: 1,
			startedAt: '2026-10-16T11:00:00.000Z',
			finishedAt: '2026-10-16T11:05:00.000Z',
			asOf: '2026-10-16'
		})
		.returning({ id: checkIn.id });
	await db.insert(paymentConfirmation).values({
		checkInId: row.id,
		itemId: PHONE,
		originalDate: '2026-10-15',
		dueDate: '2026-10-15',
		amountMinor: 4500,
		status: 'missed',
		paidMinor: null,
		carries: true
	});
}

const list = async (db: Db, payday: string) =>
	(await buildPaycheckList(db, 1, T0, d(payday)))!.lines;

/** The line's amount in minor units, from the owner's writing ("/1234.50" is 123450). */
const minorOf = (line: string) =>
	Math.round(Number(line.split('\t')[0].replace(/^[/*]/, '')) * 100);

/** The amounts on the lines between the two rules, split into every one and the unmarked ones. */
function sums(lines: string[]) {
	const [from, to] = [lines.indexOf(RULE) + 1, lines.lastIndexOf(RULE)];
	const body = lines.slice(from, to).filter((l) => l !== '');
	const total = (name: string) => minorOf(lines.find((l) => l.endsWith(`\t${name}`))!);
	return {
		all: body.reduce((n, l) => n + minorOf(l), 0),
		unmarked: body.filter((l) => !/^[/*]/.test(l)).reduce((n, l) => n + minorOf(l), 0),
		totalAll: total(TOTAL_ALL),
		totalNow: total(TOTAL_NOW)
	};
}

describe('TSK-89ee29 a part paid early on a payment in the paycheck list', () => {
	it('shows the part as paid and the rest as still to pay, and the totals add up by eye', async () => {
		const db = await household();
		expect((await part(db, CARD, '2026-10-28', 2500, 6000)).ok).toBe(true);
		const lines = await list(db, '2026-10-16');
		expect(lines).toEqual([
			'1850\tPay',
			RULE,
			'20.77\tCar insurance (set aside)',
			'17.14\tWater (set aside)',
			// The paid line first, though "left" sorts before "paid" in the alphabet.
			'/25\tCredit card minimum (paid early)',
			'35\tCredit card minimum (left of 60)',
			RULE,
			'97.91\tTotal (without the *OPTIONAL)',
			// 20.77 + 17.14 + 35.00.
			'72.91\tTotal (this paycheck)',
			'',
			// 72.91 + 25.00: what it was before anything was paid.
			'97.91\tTotal (ALL)'
		]);
		expect(sums(lines)).toMatchObject({
			all: 9791,
			unmarked: 7291,
			totalAll: 9791,
			totalNow: 7291
		});
	});

	it("agrees with the plan card: its covers 35.00 and the sets aside leave pay less the list's this-paycheck", async () => {
		const db = await household();
		await part(db, CARD, '2026-10-28', 2500, 6000);
		const plan = await buildPlan(db, 1, T0);
		if (plan.state !== 'ready') throw new Error('no plan');
		const card = plan.paychecks[0];
		expect(card.coversTotal).toBe('$35.00');
		// 185000 - 3500 - 3791 = 177709, and the list's this-paycheck is 3500 + 3791 = 7291.
		expect(card.left).toBe('$1,777.09');
		expect(sums(await list(db, '2026-10-16')).totalNow).toBe(185000 - 177709);
	});

	it('shows two parts as one paid line with their sum', async () => {
		const db = await household();
		await part(db, CARD, '2026-10-28', 2500, 6000);
		await part(db, CARD, '2026-10-28', 1500, 3500);
		const lines = await list(db, '2026-10-16');
		expect(lines).toContain('/40\tCredit card minimum (paid early)');
		expect(lines).toContain('20\tCredit card minimum (left of 60)');
		expect(sums(lines)).toMatchObject({ all: 9791, unmarked: 5791, totalNow: 5791 });
	});

	it('shows parts that pay it all as one paid line of the whole', async () => {
		const db = await household();
		await part(db, CARD, '2026-10-28', 2500, 6000);
		await part(db, CARD, '2026-10-28', 3500, 3500);
		const lines = await list(db, '2026-10-16');
		expect(lines).toContain('/60\tCredit card minimum');
		expect(lines.filter((l) => l.includes('Credit card minimum'))).toHaveLength(1);
		expect(sums(lines)).toMatchObject({ all: 9791, unmarked: 3791, totalNow: 3791 });
	});

	it('shows a whole mark made after a part as one paid line of the whole', async () => {
		const db = await household();
		await part(db, CARD, '2026-10-28', 2500, 6000);
		expect(
			await setPaidMark(db, 1, CARD, d('2026-10-28'), true, new Date('2026-10-16T12:30:00Z'))
		).toBe(true);
		const lines = await list(db, '2026-10-16');
		expect(lines).toContain('/60\tCredit card minimum');
		expect(lines.filter((l) => l.includes('Credit card minimum'))).toHaveLength(1);
		expect(sums(lines)).toMatchObject({ all: 9791, unmarked: 3791, totalNow: 3791 });
	});
});

describe('TSK-89ee29 an unpaid amount carried into a payment in the paycheck list', () => {
	it('reads as the payment plus what carried, one line, and counts both', async () => {
		const db = await household();
		await phoneMissed(db);
		const lines = await list(db, '2026-11-13');
		expect(lines).toContain('90\tPhone (45 + 45 unpaid from Oct 15)');
		const plan = await buildPlan(db, 1, T0);
		if (plan.state !== 'ready') throw new Error('no plan');
		const nov13 = plan.paychecks.find((p) => p.iso === '2026-11-13')!;
		// The plan card holds back 90.00 for the phone too, so its own total is on the list.
		expect(nov13.covers.find((c) => c.name === 'Phone')?.amount).toBe('$90.00');
		const s = sums(lines);
		expect(s.totalAll).toBe(s.all);
		expect(s.totalNow).toBe(s.unmarked);
	});

	it('with a part shows the paid part and what is left of the whole, saying what of the carry is still unpaid', async () => {
		const db = await household();
		await phoneMissed(db);
		// The part pays the carry first: 45.00 + 45.00 = 90.00 due, 30.00 paid, 60.00 left.
		expect((await part(db, PHONE, '2026-11-15', 3000, 9000)).ok).toBe(true);
		const lines = await list(db, '2026-11-13');
		const at = lines.indexOf('/30\tPhone (paid early)');
		expect(at).toBeGreaterThan(-1);
		expect(lines[at + 1]).toBe('60\tPhone (left of 90, with 15 unpaid from Oct 15)');
		const s = sums(lines);
		expect(s.totalAll).toBe(s.all);
		expect(s.totalNow).toBe(s.unmarked);
	});
});

describe('TSK-89ee29 the carry still unpaid is what the list says', () => {
	it('drops the clause when a part pays all of the carry: 90 - 60 = 30 left, carry 45 - 60 < 0', async () => {
		const db = await household();
		await phoneMissed(db);
		expect((await part(db, PHONE, '2026-11-15', 6000, 9000)).ok).toBe(true);
		const lines = await list(db, '2026-11-13');
		expect(lines).toContain('/60	Phone (paid early)');
		expect(lines).toContain('30	Phone (left of 90)');
	});
});

describe('TSK-89ee29 a payment answered at a payday update', () => {
	/** The card minimum due Oct 28 (60.00) answered at the Oct 16 update: it paid 20.00, 40.00 carries. */
	async function cardAnswered(db: Db, paidMinor: number | null) {
		const [row] = await db
			.insert(checkIn)
			.values({
				ownerId: 1,
				startedAt: '2026-10-16T11:00:00.000Z',
				finishedAt: '2026-10-16T11:05:00.000Z',
				asOf: '2026-10-16'
			})
			.returning({ id: checkIn.id });
		await db.insert(paymentConfirmation).values({
			checkInId: row.id,
			itemId: CARD,
			originalDate: '2026-10-28',
			dueDate: '2026-10-28',
			amountMinor: 6000,
			status: 'missed',
			paidMinor,
			carries: true
		});
	}

	it('lists only what was paid, and the rest once, in the next payment', async () => {
		const db = await household();
		await cardAnswered(db, 2000);
		const lines = await list(db, '2026-10-16');
		expect(lines).toContain('/20	Credit card minimum (paid at your payday update)');
		// 20.00 + 20.77 + 17.14 for all, and only the shares still to pay.
		expect(sums(lines)).toMatchObject({
			all: 5791,
			unmarked: 3791,
			totalAll: 5791,
			totalNow: 3791
		});
		// 60.00 + 40.00 unpaid, once.
		expect(await list(db, '2026-11-27')).toContain(
			'100	Credit card minimum (60 + 40 unpaid from Oct 28)'
		);
	});

	it('has no line at all when nothing was paid', async () => {
		const db = await household();
		await cardAnswered(db, null);
		const lines = await list(db, '2026-10-16');
		expect(lines.some((l) => l.includes('Credit card minimum'))).toBe(false);
		expect(sums(lines)).toMatchObject({ all: 3791, unmarked: 3791, totalAll: 3791 });
	});
});

describe('TSK-89ee29 the part-paid lines keep their order', () => {
	it('puts the paid line before the left line, whatever the names sort to, and keeps the totals', () => {
		const e = (name: string, amount: number, extra: Partial<ListEntry> = {}): ListEntry => ({
			name,
			amount: minor(amount),
			date: d('2026-10-28'),
			...extra
		});
		const result = paycheckList(
			[],
			[
				e('Rent (left of 150)', 7500, { sortAs: 'Rent 1' }),
				e('Rent (paid early)', 7500, { paid: true, sortAs: 'Rent 0' }),
				e('Phone', 4500)
			]
		);
		// Phone sorts before Rent; the two Rent lines stay in their own order.
		expect(result.blocks[0].map((l) => l.name)).toEqual([
			'Phone',
			'Rent (paid early)',
			'Rent (left of 150)'
		]);
		// 4500 + 7500 + 7500 = 19500 for all; 4500 + 7500 = 12000 still to pay.
		expect([result.all, result.currentWeek]).toEqual([19500, 12000]);
	});
});

describe('TSK-89ee29 the text, PDF and Word downloads print the same lines', () => {
	it('writes every line and total of one part-paid paycheck in all three', async () => {
		const db = await household();
		await part(db, CARD, '2026-10-28', 2500, 6000);
		const lines = await list(db, '2026-10-16');
		const latin = (b: Uint8Array) => new TextDecoder('latin1').decode(b);

		const text = new TextDecoder().decode(textFile(lines));
		expect(text).toBe(lines.map((l) => `${l}\r\n`).join(''));

		const pdf = latin(pdfFile(lines, 'Paycheck 2026-10-16'));
		const word = new TextDecoder().decode(docxFile(lines));
		for (const line of lines.filter((l) => l !== '')) {
			expect(pdf).toContain(`(${pdfString(expandTabs(line)).slice(1, -1)}) Tj`);
			// The Word file is stored, not compressed: its text is in the zip as written.
			const [amount, name] = line.split('\t');
			if (name === undefined) continue;
			expect(word).toContain(`<w:t xml:space="preserve">${xmlText(amount)}</w:t><w:tab/>`);
			expect(word).toContain(`<w:t xml:space="preserve">${xmlText(name)}</w:t>`);
		}
		for (const total of ['72.91\tTotal (this paycheck)', '97.91\tTotal (ALL)']) {
			expect(text).toContain(total);
			expect(pdf).toContain(expandTabs(total).replace(/[()]/g, '\\$&'));
		}
	});
});
