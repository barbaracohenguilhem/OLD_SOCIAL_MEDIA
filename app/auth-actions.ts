"use server";

// Server Actions for the sign-in / sign-out UI (Task 3.2).
//
// These run only on the server. The header component (AuthButtons) wires each
// one to a <form action={...}> so clicking a button performs the action and
// then reloads the page with the new signed-in / signed-out state.
//
//   - signInWithGoogle(): starts the real Google OAuth flow (Req 1.1, 1.2).
//   - signOutEverywhere(): clears the session, for BOTH Google and dev sessions
//     (Req 1.3).
//   - signInAsDevTestUser(): the development-only test-user shortcut (Req 1.4),
//     refused outside development.

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { signIn, signOut } from "@/auth";
import {
  createDevUserSession,
  DEV_SESSION_COOKIE,
  isDevLoginEnabled,
} from "@/lib/dev-auth";

/**
 * Starts the real "Sign in with Google" flow. NextAuth redirects the browser to
 * Google and back; afterwards the user lands on the home page, signed in.
 */
export async function signInWithGoogle(): Promise<void> {
  await signIn("google", { redirectTo: "/" });
}

/**
 * Signs the current user out and clears their session. Works for a Google
 * session and for a dev test-user session alike, because both are ordinary
 * database sessions as far as NextAuth is concerned.
 */
export async function signOutEverywhere(): Promise<void> {
  await signOut({ redirectTo: "/" });
}

/**
 * Development-only: sign in as the seeded "Dev Test User" WITHOUT Google.
 *
 * Refuses to do anything unless the dev-login flag is on AND we are not in
 * production. On success it sets the session-token cookie and sends the user
 * back to the home page, now signed in.
 *
 * If the database is not reachable (DATABASE_URL blank or the DB is down) it
 * redirects back with ?devauth=nodb so the UI can show a friendly explanation,
 * because database sessions genuinely require a live database.
 */
export async function signInAsDevTestUser(): Promise<void> {
  if (!isDevLoginEnabled()) {
    // Silently no-op in production / when the flag is off. The UI never renders
    // the button in that case, so reaching here means a stale/forged request.
    redirect("/");
  }

  let session: { sessionToken: string; expires: Date };
  try {
    session = await createDevUserSession();
  } catch {
    // Almost always a missing/blank DATABASE_URL. Signal the UI to explain it.
    redirect("/?devauth=nodb");
  }

  const cookieStore = await cookies();
  cookieStore.set(DEV_SESSION_COOKIE, session.sessionToken, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    expires: session.expires,
    // Dev runs over http, so this cookie is intentionally not "secure".
    secure: false,
  });

  redirect("/");
}
