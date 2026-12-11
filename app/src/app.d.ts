// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	namespace App {
		interface Error {
			/** Shown on the error page so a report can be matched to its log line. */
			requestId?: string;
		}
		interface Locals {
			requestId: string;
			/** The signed-in owner, or null. Set by the guard in hooks.server.ts on every request. */
			ownerId: number | null;
		}
		// interface PageData {}
		interface PageState {
			/** The task open in the dev-only /management drawer; the back button closes it. */
			task?: string;
			/** The Plan's "Paid early" box is open for this payment (`itemId~originalDate`). */
			paying?: string;
			/** Which of the home screen's boxes is open: "Paid early", "Add an expense" or "Update my balance". */
			box?: 'pay' | 'add' | 'balance';
			/** What the home screen's box is open for: the payment (`itemId~originalDate`) for "Paid early". */
			key?: string;
			/** One expense, open in a box over Home or the Expenses list; Back closes it. */
			expense?: import('#lib/expenses/openExpense.ts').ExpenseInBox;
			/** One tag, open in a box over Settings › Tags; Back closes it. */
			tag?: import('#lib/tags/TagBox.svelte').TagInBox;
			/** The "Confirm it is you" box is open on this page; the back button closes it. */
			confirming?: boolean;
			/** The "Change your email" box on Settings > Security is open. */
			changingEmail?: boolean;
		}
		// interface Platform {}
	}
}

export {};
