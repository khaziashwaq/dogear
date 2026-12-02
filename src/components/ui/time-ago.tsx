"use client";

import { createContext, useContext, useSyncExternalStore } from "react";
import { formatDate, timeAgo } from "@/lib/utils";

/*
 * Relative times ("6h") and dates depend on the clock and the time zone, and the server's and the
 * reader's differ. Worked out separately on each side, the server HTML and the browser's first render
 * disagreed whenever a label ticked over in between, the reader's clock was a little off, or a date
 * fell near midnight. React then threw the server HTML away and re-rendered the page (error #418).
 *
 * So the server render and hydration both use the request's clock and UTC, and the reader's own clock
 * and time zone take over straight after hydration (and for anything rendered later, in the browser).
 */

const RequestTime = createContext<number | null>(null);

/** Wraps the app in the root layout, with the time the request was rendered. */
export function RequestTimeProvider({ now, children }: { now: number; children: React.ReactNode }) {
  return <RequestTime.Provider value={now}>{children}</RequestTime.Provider>;
}

const subscribeNever = () => () => {};
/** False on the server and while hydrating, true afterwards. */
const useHydrated = () => useSyncExternalStore(subscribeNever, () => true, () => false);

export function TimeAgo({ iso }: { iso: string }) {
  const requestTime = useContext(RequestTime);
  const hydrated = useHydrated();
  return <time dateTime={iso}>{hydrated ? timeAgo(iso) : timeAgo(iso, requestTime ?? Date.parse(iso), "UTC")}</time>;
}

export function LocalDate({ iso }: { iso: string }) {
  const hydrated = useHydrated();
  return <time dateTime={iso}>{formatDate(iso, hydrated ? undefined : "UTC")}</time>;
}
