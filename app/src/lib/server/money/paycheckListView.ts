/**
 * One paycheck of the plan as the owner's own list (Paycheck List Export). The plan decides what the
 * paycheck covers, exactly as on the Plan page; this adds the owner's groups, the optional marks and
 * what is already paid, and hands the lines to a writer.
 */
import type { CalDate } from '#lib/domain/dates.ts';
import { entryFor, ledger, type Ledger } from '#lib/domain/carry.ts';
import { minor } from '#lib/domain/money.ts';
import { listAmount, listLines, paycheckList, type ListEntry } from '#lib/domain/paycheckList.ts';
import { planPaychecks, type Paycheck } from '#lib/domain/plan.ts';
import type { Item } from '#lib/domain/schedule.ts';
import type { Db } from '#lib/server/db/open.ts';
import { listOutstanding } from './checkin.ts';
import { occurrenceKey } from './checkinForm.ts';
import { leftWords } from './home.ts';
import { PLAN_LENGTH } from './planView.ts';
import {
	listCarryAnswers,
	listPaidParts,
	loadPlan,
	paidOccurrences,
	standingPaidMarks
} from './store.ts';

/**
 * Every line the paycheck must cover: its bills and loan payments, then the yearly and quarterly
 * shares it sets aside, so the list adds up to what the Plan page says the paycheck must cover.
 *
 * A payment a part or a carry touches reads as on the Plan page (ADR-0034): a part paid early is its
 * own `/` line and what is left is the line still to pay, with what carried into it said in words.
 * A payment paid whole is one `/` line of everything it paid.
 */
export function listEntries(
	p: Paycheck,
	items: readonly Item[],
	paid: ReadonlySet<string>,
	/** The day the list is made, to word dates like the Plan page ("Nov 25", with a year only if it differs). */
	today: CalDate = p.payday,
	/** The walk the plan was made with: what each payment has left, what parts and answers paid. */
	walk?: Ledger
): ListEntry[] {
	const labels = (itemId: string) => {
		const item = items.find((i) => i.id === itemId);
		return {
			...(item?.group ? { group: item.group } : {}),
			...(item?.optional ? { optional: true } : {})
		};
	};
	const money = (n: number) => listAmount(minor(n));
	const covers = p.covers.flatMap((o): ListEntry[] => {
		const base = { name: o.name, date: o.date, ...labels(o.itemId) };
		const carried = o.carriedIn ?? 0;
		const parts = o.paidSoFar ?? 0;
		const markedPaid = paid.has(occurrenceKey(o.itemId, o.originalDate));
		if (o.answered) {
			// A payday update settled it: only what the parts and the update paid is paid; what it left
			// unpaid is in the next payment, so nothing else of it is listed.
			const entry = walk ? entryFor(walk, o.itemId, o.originalDate) : undefined;
			const settled = entry ? entry.partsTotal + entry.answerPaid : o.amount;
			if (settled === 0) return [];
			return [
				{
					...base,
					name: entry ? `${o.name} (paid at your payday update)` : o.name,
					amount: minor(settled),
					paid: true
				}
			];
		}
		if (o.paidEarly || markedPaid) {
			// Paid whole: what the parts and the mark paid together. Parts that paid it all: their sum.
			const whole = minor(
				o.left === 0 && o.full !== undefined ? parts : (o.full ?? o.amount) + carried
			);
			return [{ ...base, amount: whole, paid: true }];
		}
		if (o.full === undefined || o.left === undefined) {
			return [{ ...base, amount: o.amount }];
		}
		// "left of 15000, with 7500 unpaid from Nov 25": the plan's words, without the amount, which
		// is the line's own. A part pays the carry first, so what is still unpaid of it is `carryLeft`.
		const entry = walk ? entryFor(walk, o.itemId, o.originalDate) : undefined;
		const said = leftWords(
			{
				left: o.left,
				full: o.full,
				paidSoFar: o.paidSoFar,
				carriedIn: o.carriedIn,
				carriedFrom: o.carriedFrom,
				carryLeft: entry?.carryLeft
			},
			money,
			today
		);
		const words = said && parts > 0 ? said.slice(money(o.left).length + 1) : (said ?? null);
		if (words === null) return [{ ...base, amount: o.amount }];
		const rest: ListEntry = {
			...base,
			name: `${o.name} (${words})`,
			amount: o.left,
			sortAs: `${o.name} 1`
		};
		if (parts === 0) return [rest];
		return [
			{
				...base,
				name: `${o.name} (paid early)`,
				amount: parts,
				paid: true,
				sortAs: `${o.name} 0`
			},
			rest
		];
	});
	return [
		...covers,
		...p.setAsides.map((s) => ({
			name: `${s.name} (set aside)`,
			amount: s.share,
			// A share is put aside on the payday itself.
			date: p.payday,
			...labels(s.itemId)
		}))
	];
}

/** The list for one of the next paychecks, or null when that payday is not one of them. */
export async function buildPaycheckList(
	db: Db,
	ownerId: number,
	now: Date,
	payday: CalDate
): Promise<{ lines: string[] } | null> {
	const plan = await loadPlan(db, ownerId, now);
	const zone = plan.settings.timeZone;
	const paidMarks = await standingPaidMarks(db, ownerId, plan.items, zone);
	const paidParts = await listPaidParts(db, ownerId, plan.items, zone);
	const carryAnswers = await listCarryAnswers(db, ownerId, plan.items);
	const missed = new Set(
		(await listOutstanding(db, ownerId, plan.items)).map((o) => `${o.itemId}|${o.originalDate}`)
	);
	// The same walk the Plan page makes, so the list and the plan never disagree.
	const walk = ledger({
		items: plan.items,
		overrides: plan.overrides,
		today: plan.today,
		paidParts,
		paidMarks,
		carryAnswers,
		missed
	});
	const paycheck = planPaychecks(plan.items, plan.overrides, plan.today, PLAN_LENGTH, paidMarks, {
		ledger: walk,
		carryAnswers,
		paidParts,
		today: plan.today
	}).find((p) => p.payday === payday);
	if (!paycheck) return null;
	const paid = await paidOccurrences(db, ownerId, plan.items);
	const list = paycheckList(
		paycheck.pays.map((o) => ({ name: o.name, amount: o.amount })),
		listEntries(paycheck, plan.items, paid, plan.today, walk)
	);
	return { lines: listLines(list) };
}
