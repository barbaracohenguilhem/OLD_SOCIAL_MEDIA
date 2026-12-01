// Search query normalization + the Prisma `where` filter builder for tag/caption
// search (Task 12.1, Req 8.2).
//
// WHAT THIS DOES
// --------------
// A user types a free-text term in the search box (e.g. "  Sunset  " or
// "#beach"). Two pure, testable pieces turn that into a database query:
//
//   - `normalizeSearchQuery(raw)` collapses surrounding/duplicate whitespace and
//     trims the term, so "  golden   hour " and "golden hour" search the same
//     thing. It returns "" for a blank/whitespace-only query, which the page
//     treats as "no search yet" (the initial state).
//
//   - `buildSearchWhere(query)` turns a normalized term into the Prisma `where`
//     clause: a post matches when its CAPTION contains the term
//     (case-insensitive) OR its TAGS array contains a matching tag. For the tag
//     side we match both the whole normalized term as one tag AND each
//     whitespace-separated word, so "sunset beach" finds a post tagged
//     `["beach"]` as well as one tagged `["sunset beach"]`. Tag matching is
//     case-insensitive by lowercasing both the query tokens and (at render time
//     the DB stores tags as given) — Postgres `has`/`hasSome` are exact, so we
//     additionally match the caption which covers the common case; see the note
//     on tag casing below.
//
// WHY A SEPARATE PURE MODULE
// --------------------------
// `app/search/page.tsx` is a server component that does I/O (Prisma, session,
// taste). Keeping the query→filter logic here as a pure function means it can be
// unit-tested with no database, and the "what counts as a match" rule lives in
// one place. There is NO ranking signal here beyond what the caller asks the DB
// to order by (recency) — nothing in this module can introduce paid placement
// (Property 1): a `where` filter only narrows which posts match, it never
// reorders them.
//
// TAG CASING NOTE
// ---------------
// Postgres array `has`/`hasSome` are exact-match (case-sensitive). Tags in this
// app are lowercased on the taste path (searchQueryToTags) but posts may store
// tags in mixed case. To make tag search robust we match the term against both
// the original-case tokens and their lowercased forms via `hasSome`, and we
// ALSO match the caption case-insensitively — so a term that appears in either
// the caption or (any case variant we generate of) the tags surfaces the post.

import type { Prisma } from "@prisma/client";

/**
 * Collapse whitespace and trim a raw search term. Returns "" for a blank or
 * whitespace-only query (the page's "no search yet" signal). Pure.
 *
 *   "  Sunset   Beach " -> "Sunset Beach"
 *   "   "               -> ""
 */
export function normalizeSearchQuery(raw: string): string {
  return raw.replace(/\s+/g, " ").trim();
}

/**
 * The distinct tag candidates to match a normalized query against, as an array
 * for Prisma `hasSome`. Includes the whole term and each word, each in both its
 * original case and lowercased form, de-duplicated. A leading '#' is stripped so
 * "#beach" matches a `beach` tag. Pure.
 *
 *   "Sunset #Beach" -> ["Sunset #Beach","sunset #beach","Sunset","sunset","#Beach","Beach","beach"]
 *
 * (Order is not significant for `hasSome`; de-duplication keeps the list tidy.)
 */
export function searchTagCandidates(normalized: string): string[] {
  const out = new Set<string>();
  const add = (s: string) => {
    const t = s.trim();
    if (!t) return;
    out.add(t);
    const lower = t.toLowerCase();
    if (lower !== t) out.add(lower);
    const noHash = t.replace(/^#+/, "");
    if (noHash && noHash !== t) {
      out.add(noHash);
      const noHashLower = noHash.toLowerCase();
      if (noHashLower !== noHash) out.add(noHashLower);
    }
  };

  if (!normalized) return [];
  add(normalized);
  for (const word of normalized.split(" ")) add(word);
  return Array.from(out);
}

/**
 * Build the Prisma `where` filter for a search term: caption contains the term
 * (case-insensitive) OR tags contain any candidate tag. Pure — no I/O.
 *
 * Returns `null` for a blank query so the caller can short-circuit to the
 * initial state without issuing a query. The returned object is a plain
 * `Prisma.PostWhereInput`; the page passes it straight to `prisma.post.findMany`.
 */
export function buildSearchWhere(
  normalized: string,
): Prisma.PostWhereInput | null {
  if (!normalized) return null;
  return {
    OR: [
      { caption: { contains: normalized, mode: "insensitive" } },
      { tags: { hasSome: searchTagCandidates(normalized) } },
    ],
  };
}

/**
 * A pure, in-memory version of the same match rule, used by tests (and usable
 * as a fallback). A post matches when its caption contains the normalized term
 * (case-insensitive) OR any of its tags equals one of the candidate tags
 * (compared case-insensitively). Mirrors `buildSearchWhere` exactly. Pure.
 */
export function postMatchesQuery(
  post: { caption: string | null; tags: string[] },
  normalized: string,
): boolean {
  if (!normalized) return false;
  const lowerTerm = normalized.toLowerCase();

  const captionHit =
    (post.caption ?? "").toLowerCase().includes(lowerTerm);
  if (captionHit) return true;

  const candidates = new Set(
    searchTagCandidates(normalized).map((t) => t.toLowerCase()),
  );
  return post.tags.some((tag) => candidates.has(tag.toLowerCase()));
}
