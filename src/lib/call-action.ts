import { unstable_rethrow } from "next/navigation";
import type { Result } from "@/lib/action-result";

/**
 * Call a server action from the browser. A dropped connection, a new deploy mid-session or a server
 * error makes the call itself throw; uncaught, that escapes the transition and the error screen replaces
 * the page, taking whatever the reader typed with it. Here it becomes an ordinary failed result, so the
 * component keeps its state, rolls back any optimistic change and says what happened.
 */
export async function callAction<A extends unknown[], T>(action: (...args: A) => Promise<Result<T>>, ...args: A): Promise<Result<T>> {
  try {
    return await action(...args);
  } catch (err) {
    unstable_rethrow(err); // redirect() / notFound() from the action still navigate
    console.error("[dogear] action failed", err);
    return { ok: false, error: actionFailureMessage() };
  }
}

export function actionFailureMessage() {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "You're offline, so that wasn't saved. Try again once you're back online.";
  return "Couldn't reach dogear, so that wasn't saved. Please try again.";
}
