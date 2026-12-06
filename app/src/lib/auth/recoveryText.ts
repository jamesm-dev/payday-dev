/*
 * The text a person keeps of their recovery codes (TSK-019607): copied to the clipboard or saved as a
 * file, the same words either way. It holds the codes and where they work, and nothing about the person
 * (no email). CRLF line endings, so Windows Notepad shows separate lines.
 */

/** The local date as YYYY-MM-DD (the person's own day, not UTC). */
export function localDate(when: Date): string {
	const pad = (n: number) => String(n).padStart(2, '0');
	return `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}`;
}

export function recoveryCodesText(codes: string[], when: Date, site: string): string {
	return [
		'Payday recovery codes',
		`Made on ${localDate(when)}`,
		`Site: ${site}`,
		'',
		'Each code works once. Use one if you forget your password. Keep this file private.',
		'',
		...codes,
		''
	].join('\r\n');
}

export const recoveryFileName = (when: Date) => `payday-recovery-codes-${localDate(when)}.txt`;
