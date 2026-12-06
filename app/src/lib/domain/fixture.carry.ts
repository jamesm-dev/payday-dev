/** Helpers for the part-payment and carry tests (TSK-817dfa, TSK-068ff0, TSK-d69f36, TSK-08d8cd). */
import { parseCalDate as d } from './dates.ts';
import { minor } from './money.ts';
import type { CarryAnswer, PaidPart } from './schedule.ts';

let counter = 0;

/** A part of `amount` on the occurrence of `itemId` due `due`, made on `paidOn` at `time` (UTC). */
export function part(
	itemId: string,
	due: string,
	amount: number,
	paidOn: string,
	time = '10:00:00Z'
): PaidPart {
	counter += 1;
	return {
		id: `part-${counter}`,
		itemId,
		originalDate: d(due),
		amount: minor(amount),
		paidOn: d(paidOn),
		markedAt: `${paidOn}T${time}`
	};
}

/** A payday-update answer (given from Phase 14 on): `asked` was the amount, `paid` what was paid. */
export function answer(
	itemId: string,
	due: string,
	asked: number,
	paid: number,
	answeredAt = '2026-01-01T00:00:00Z'
): CarryAnswer {
	return { itemId, originalDate: d(due), asked: minor(asked), paid: minor(paid), answeredAt };
}
