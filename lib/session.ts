// Session helpers for server components and route handlers.
//
// Everywhere on the server (a React Server Component, a route handler, a server
// action) you can ask "who is signed in?" by calling these helpers rather than
// reaching for NextAuth's `auth()` directly. That keeps a single, friendly
// surface and one place to adjust if the auth shape ever changes.
//
// Usage in a server component:
//
//     import { getCurrentUser } from "@/lib/session";
//     const user = await getCurrentUser();
//     if (!user) { ...show signed-out UI... }
//
// Usage in a route handler (app/api/.../route.ts):
//
//     const user = await getCurrentUser();
//     if (!user) return new Response("Unauthorized", { status: 401 });

import { auth } from "@/auth";
import type { Session } from "next-auth";

/**
 * The signed-in user, as stored on the session (id, name, email, image), or
 * `null` when no one is signed in.
 */
export type CurrentUser = Session["user"] | null;

/**
 * Returns the full session (or null). Thin wrapper over NextAuth's `auth()` so
 * callers never import from the root config directly.
 */
export async function getSession(): Promise<Session | null> {
  return auth();
}

/**
 * Returns the current signed-in user, or null if there is no session. This is
 * the helper most server code should use.
 */
export async function getCurrentUser(): Promise<CurrentUser> {
  const session = await auth();
  return session?.user ?? null;
}
