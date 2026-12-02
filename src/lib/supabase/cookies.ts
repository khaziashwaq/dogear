import type { CookieOptions, CookieOptionsWithName } from "@supabase/ssr";

/**
 * Auth cookies are for the server only: the app never runs a Supabase client in the browser, so page
 * scripts have no reason to read the session (an XSS bug couldn't lift it). Secure outside local dev.
 */
export const AUTH_COOKIE_OPTIONS: CookieOptionsWithName = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/",
};

/** A session idle for 30 days signs out; each token refresh (hourly while in use) rewrites the cookie. */
const MAX_AGE = 60 * 60 * 24 * 30;

/** @supabase/ssr always asks for a 400-day cookie; keep its deletions (maxAge 0) and cap the rest. */
export function authCookie(options: CookieOptions = {}): CookieOptions {
  const maxAge = options.maxAge === 0 ? 0 : Math.min(options.maxAge ?? MAX_AGE, MAX_AGE);
  return { ...options, ...AUTH_COOKIE_OPTIONS, maxAge };
}
