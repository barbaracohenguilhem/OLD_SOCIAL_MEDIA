// Auth.js / NextAuth v5 configuration for Veo.
//
// This is the single source of truth for authentication. It wires up:
//   - the Google OAuth provider (real "Sign in with Google")
//   - the Prisma adapter, so users and sessions are stored in our database
//
// The adapter handles the "create on first sign-in, retrieve afterwards"
// behaviour automatically: the first time someone signs in with a given Google
// account, it creates a `User` row (and a linked `Account` row); on every later
// sign-in it finds that same `Account` and returns the existing `User`.
//
// Secrets come from .env.local (never hard-coded). See KEYS.md for how to get
// AUTH_GOOGLE_ID / AUTH_GOOGLE_SECRET from the Google Cloud Console and how
// AUTH_SECRET is generated. NextAuth reads AUTH_SECRET from the environment
// automatically.

import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { PrismaAdapter } from "@auth/prisma-adapter";

import { prisma } from "@/lib/prisma";

export const { handlers, signIn, signOut, auth } = NextAuth({
  // Persist users, accounts, and sessions in Postgres via Prisma.
  adapter: PrismaAdapter(prisma),

  // Database-backed sessions: the session lives in the `Session` table, which
  // the Prisma adapter manages. This matches the schema added in Task 2.1.
  session: { strategy: "database" },

  providers: [
    // NextAuth v5 reads AUTH_GOOGLE_ID and AUTH_GOOGLE_SECRET from the
    // environment by default; passing them explicitly keeps it obvious where
    // the values come from.
    Google({
      clientId: process.env.AUTH_GOOGLE_ID,
      clientSecret: process.env.AUTH_GOOGLE_SECRET,
    }),
  ],

  callbacks: {
    // Expose the database user id on the session so server code can key off a
    // stable identifier. With the database strategy, `user` is the adapter's
    // persisted User row.
    session({ session, user }) {
      if (session.user) {
        session.user.id = user.id;
      }
      return session;
    },
  },
});
