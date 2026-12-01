// NextAuth catch-all route handler.
//
// Auth.js builds a single set of request handlers in auth.ts; this file simply
// exposes them to Next.js at /api/auth/*. The Google sign-in callback URL is:
//
//     http://localhost:3000/api/auth/callback/google   (development)
//
// which is the redirect URI you register in the Google Cloud Console
// (see KEYS.md). Do not add any logic here — keep it a thin re-export so the
// configuration stays in one place.

import { handlers } from "@/auth";

export const { GET, POST } = handlers;
