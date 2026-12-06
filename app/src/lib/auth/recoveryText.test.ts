import { describe, expect, it } from 'vitest';
import { localDate, recoveryCodesText, recoveryFileName } from './recoveryText.ts';

const CODES = ['AAAA-BBBB-CCCC-DDDD', 'EEEE-FFFF-GGGG-HHHH'];
const WHEN = new Date(2026, 11, 6, 23, 59);

describe('TSK-019607 the recovery codes text', () => {
	const text = recoveryCodesText(CODES, WHEN, 'https://payday.example/');

	it('has the title, the date made, the site and the once-only line', () => {
		expect(text).toContain('Payday recovery codes');
		expect(text).toContain('Made on 2026-12-06');
		expect(text).toContain('Site: https://payday.example/');
		expect(text).toContain(
			'Each code works once. Use one if you forget your password. Keep this file private.'
		);
	});

	it('has every code on a line of its own', () => {
		for (const code of CODES) expect(text.split('\r\n')).toContain(code);
	});

	it('uses CRLF everywhere, and never a bare line feed', () => {
		expect(text).toContain('\r\n');
		expect(text.replace(/\r\n/g, '')).not.toContain('\n');
	});

	it('names the file with the local date, and holds no email', () => {
		expect(recoveryFileName(WHEN)).toBe('payday-recovery-codes-2026-12-06.txt');
		expect(localDate(new Date(2026, 0, 5))).toBe('2026-01-05');
		expect(text).not.toContain('@');
	});
});
