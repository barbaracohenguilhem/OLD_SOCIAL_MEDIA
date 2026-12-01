// Module augmentation for NextAuth.
//
// By default `session.user` has only name / email / image. Our session callback
// in auth.ts copies the database user id onto it, so we widen the type here to
// make `session.user.id` available (and type-safe) everywhere.

import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
    } & DefaultSession["user"];
  }
}
