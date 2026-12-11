import type { SubmitFunction } from '$app/forms';

/** Where a save goes with no signal: the offline page, saying it was not saved (#lib/offline/guard.js). */
const UNSAVED = '/offline?unsaved=1';

/**
 * How a form in a box over a page answers, with script (`use:enhance`): a refusal stays in the box,
 * with its words; anything saved loads the page under the box again, in full, in place of the box's
 * own history entry, so the page shows the change and Back does not open the box again.
 *
 * With no signal, nothing is sent: the offline page says it was not saved, as it does for a plain
 * form (guard.js leaves a form its page's script handles to that script). The same when the signal
 * goes while it is being sent.
 *
 * A full load, never goto(): a client-side navigation with a box open crashes Safari (WebKit), as it
 * did for "Confirm it is you" (commit 3af1e8c).
 */
export const boxSubmit =
	(back: string, refused: (data: Record<string, unknown> | undefined) => void): SubmitFunction =>
	({ cancel }) => {
		if (navigator.onLine === false) {
			cancel();
			location.assign(UNSAVED);
			return;
		}
		return async ({ result }) => {
			if (result.type === 'redirect' || result.type === 'success') {
				location.replace(new URL(back, location.href).href);
			} else if (result.type === 'error' && navigator.onLine === false) {
				location.assign(UNSAVED);
			} else {
				refused(result.type === 'failure' ? result.data : undefined);
			}
		};
	};

/** What a box says when the site could not save, for a reason that is not the person's. */
export const WENT_WRONG = 'Something went wrong. Please try again.';
