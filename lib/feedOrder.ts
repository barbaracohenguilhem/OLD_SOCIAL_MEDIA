// Feed ordering — the chronological home-feed sort key, extracted as a pure
// function so the "no paid placement" invariant (Task 9.3, Req 3.2 / Property 1)
// can be proven hermetically, without a database.
//
// WHAT THIS DOES
// --------------
// The home feed (app/page.tsx) renders posts newest-first. In the running app
// that ordering is produced by the Prisma query `orderBy: { createdAt: "desc" }`.
// This module reproduces exactly that rule as a pure function of the posts it is
// given, so the ordering can be tested in isolation:
//
//     orderPostsForFeed(posts) === posts sorted by createdAt, newest first.
//
// WHY THIS IS THE WHOLE STORY (Req 3.2 / Property 1)
// --------------------------------------------------
// Recency is the ONLY sort key. The comparator reads a post's `createdAt` and
// nothing else. The `FeedOrderable` shape below carries only `id` and
// `createdAt` — there is no field for a bid, a sponsorship, a "promoted" flag,
// or any advertiser signal, so there is nowhere for paid placement to enter and
// no branch that could read one. A post cannot be ordered up because someone
// paid, because "someone paid" is not a representable fact here. Task 9.3's
// property test drives this function with arbitrary posts carrying arbitrary
// extra fields and asserts the order never changes.
//
// PURITY / TESTABILITY
// --------------------
// Pure function of its argument: same posts => same order, no I/O, no clock,
// no global state. The sort does not mutate the caller's array (it copies
// first). Ties on `createdAt` break by `id` so the order is total and stable —
// the same determinism the Prisma result is relied on to have at demo scale.

/**
 * The only fields feed ordering may depend on: a stable `id` (for a
 * deterministic tie-break) and the `createdAt` timestamp (the sole sort key).
 *
 * There is intentionally NO `sponsored`, `promoted`, `paid`, `bid`, `ad`, or
 * any advertiser field — see the header note. Callers pass full post rows; the
 * comparator structurally cannot read anything but these two fields.
 */
export interface FeedOrderable {
  id: string;
  createdAt: Date;
}

/**
 * Order posts for the chronological home feed: newest `createdAt` first, ties
 * broken by `id` for a total, stable ordering. Pure — returns a new array and
 * does not mutate the input.
 *
 * This mirrors the feed's Prisma query (`orderBy: { createdAt: "desc" }`); the
 * app can order a fetched list through this function, or simply rely on the
 * matching query, with the invariant proven here either way.
 */
export function orderPostsForFeed<T extends FeedOrderable>(posts: T[]): T[] {
  return [...posts].sort((a, b) => {
    const at = a.createdAt.getTime();
    const bt = b.createdAt.getTime();
    if (bt !== at) return bt - at; // recency is the ONLY sort key, newest first
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0; // stable, deterministic tie-break
  });
}
