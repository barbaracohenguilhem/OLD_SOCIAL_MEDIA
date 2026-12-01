// Development-only test-user sign-in.
//
// WHY THIS EXISTS (Requirement 1.4)
// ---------------------------------
// Real sign-in uses Google OAuth (see auth.ts). But while building the app you
// may not have Google credentials wired up yet, and you still want to SEE what
// the signed-in UI looks like (your name + avatar in the header, the sign-out
// button, etc.). This module provides a shortcut that signs you in as a fake
// "Test User" — WITHOUT Google — so the rest of the app can be built and viewed.
//
// SAFETY: this path is triple-gated so it can NEVER run in production:
//   1. It is only enabled when NODE_ENV !== "production".
//   2. AND only when you explicitly set AUTH_ENABLE_DEV_LOGIN=true in .env.local.
//   3. The UI entry point (the dev sign-in button) is only rendered when (1)+(2)
//      are true, so in normal use it does not appear at all.
//
// HOW THE SESSION IS CREATED
// --------------------------
// Our app uses database-backed sessions (auth.ts -> session.strategy = "database"),
// where each signed-in session is a row in the `Session` table and the browser
// holds a matching session-token cookie. To sign in the test user we do exactly
// what the Google flow would do: upsert the test User row, create a Session row
// for it, and set the session-token cookie. The normal `auth()` / `signOut()`
// machinery then treats it like any other session.
//
// IMPORTANT: because sessions live in the database, the dev test-user path needs
// a working DATABASE_URL (a live Postgres, e.g. Neon). Without a database the
// button will report that the database is not configured. This is expected — it
// is the one external dependency the dev shortcut cannot avoid, because the whole
// app stores sessions in the database.

import { randomUUID } from "node:crypto";

import { prisma } from "@/lib/prisma";

/** The fixed identity used by the development-only test-user sign-in. */
export const DEV_TEST_USER = {
  email: "dev-test-user@veo.local",
  name: "Dev Test User",
  // A simple inline SVG avatar so the signed-in UI shows a real picture even
  // without an external image host.
  image:
    "data:image/svg+xml;utf8," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" rx="48" fill="#6b4fbb"/><text x="50%" y="54%" font-family="system-ui,sans-serif" font-size="40" fill="#fff" text-anchor="middle" dominant-baseline="middle">DT</text></svg>`,
    ),
} as const;

/**
 * Whether the development-only test-user sign-in is enabled.
 *
 * Both conditions must hold:
 *   - we are NOT in production, and
 *   - AUTH_ENABLE_DEV_LOGIN is explicitly set to "true".
 *
 * Used by both the server action (to refuse to run otherwise) and the UI (to
 * decide whether to render the button at all).
 */
export function isDevLoginEnabled(): boolean {
  return (
    process.env.NODE_ENV !== "production" &&
    process.env.AUTH_ENABLE_DEV_LOGIN === "true"
  );
}

/**
 * The name of the Auth.js session cookie. In development the app is served over
 * http, so Auth.js uses the non-secure cookie name. (In production Auth.js would
 * use the `__Secure-` prefixed name — but this whole module never runs there.)
 */
export const DEV_SESSION_COOKIE = "authjs.session-token";

/** How long the dev session lasts before it needs re-creating (30 days). */
const DEV_SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

/**
 * Creates (or reuses) the test User and opens a fresh database Session for it.
 *
 * Returns the session token the caller should store in the session-token cookie,
 * and when the session expires. Throws if the database is unreachable so the
 * caller can show a friendly "database not configured" message.
 */
export async function createDevUserSession(): Promise<{
  sessionToken: string;
  expires: Date;
}> {
  // Upsert the test user: create it the first time, reuse it afterwards. This
  // mirrors the "create on first sign-in, retrieve after" behaviour of OAuth.
  const user = await prisma.user.upsert({
    where: { email: DEV_TEST_USER.email },
    update: {},
    create: {
      email: DEV_TEST_USER.email,
      name: DEV_TEST_USER.name,
      image: DEV_TEST_USER.image,
    },
  });

  const sessionToken = randomUUID();
  const expires = new Date(Date.now() + DEV_SESSION_MAX_AGE_SECONDS * 1000);

  // Create the same kind of Session row the Prisma adapter would create for a
  // real OAuth sign-in, so auth()/getCurrentUser() resolve it normally.
  await prisma.session.create({
    data: {
      sessionToken,
      userId: user.id,
      expires,
    },
  });

  return { sessionToken, expires };
}
