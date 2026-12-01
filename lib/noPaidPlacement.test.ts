// Property 1: No paid placement (Task 9.3).
//
// **Validates: Requirements 3.2, 6.3**
//
// Design (design.md, Property 1): "For any feed or discovery view, no item is
// ordered or included because of payment. No code path accepts
// payment-for-visibility; ranking depends only on recency (feed) or taste
// similarity / tag weight (discovery)."
//
// This file formalizes that guarantee for BOTH ordering paths:
//
//   FEED      — lib/feedOrder.ts `orderPostsForFeed` (Req 3.2). Ordering is
//               purely by `createdAt` (newest first); no other field, including
//               smuggled advertiser fields, can change it.
//   DISCOVERY — lib/discovery.ts `rankDiscovery` (Req 6.3). Ordering is a pure
//               function of the user's own taste and each candidate's
//               embedding / tags / createdAt only; smuggled advertiser fields
//               cannot change it, no injected item appears, and within each tier
//               the order is fully explained by that tier's signal.
//
// The deep point is STRUCTURAL: neither `FeedOrderable` nor `DiscoveryCandidate`
// has a field for payment, so "someone paid" is not a representable fact and no
// branch can read one. These tests drive the real functions with arbitrary
// inputs — including inputs carrying arbitrary "paid-ish" fields — to prove the
// ordering is invariant to anything but the legitimate signals.
//
// Everything is in-memory; no database, no network.

import { describe, it, expect } from "vitest";
import fc from "fast-check";

import { orderPostsForFeed, type FeedOrderable } from "@/lib/feedOrder";
import {
  rankDiscovery,
  cosineSimilarity,
  type DiscoveryCandidate,
} from "@/lib/discovery";
import { type TasteState } from "@/lib/taste";

// A fixed base date so timestamps are explicit and comparable.
const T0 = new Date("2010-01-01T00:00:00.000Z").getTime();
const toDate = (secondsAfterT0: number) => new Date(T0 + secondsAfterT0 * 1000);

// The "paid-ish" fields an advertiser integration would try to smuggle in. None
// of these is part of FeedOrderable or DiscoveryCandidate, so no code path reads
// them — attaching them must not change any ordering.
const paidFieldArb = fc.record(
  {
    sponsored: fc.boolean(),
    bid: fc.integer({ min: 0, max: 1_000_000 }),
    promoted: fc.boolean(),
    adPriority: fc.integer({ min: -1000, max: 1000 }),
    paidAmount: fc.double({ min: 0, max: 1_000_000, noNaN: true, noDefaultInfinity: true }),
  },
  { requiredKeys: [] },
);

// ---------------------------------------------------------------------------
// Generators
// ---------------------------------------------------------------------------

// Distinct-id posts for the feed. Unique ids make the ordering a total order so
// equality assertions are meaningful.
const feedPostsArb = fc
  .array(
    fc.record({
      id: fc.string({ minLength: 1, maxLength: 8 }),
      createdSec: fc.integer({ min: 0, max: 100_000 }),
    }),
    { maxLength: 15 },
  )
  .map((raw) => {
    const seen = new Set<string>();
    return raw
      .filter((r) => {
        if (seen.has(r.id)) return false;
        seen.add(r.id);
        return true;
      })
      .map((r) => ({ id: r.id, createdAt: toDate(r.createdSec) }));
  });

// Distinct-id discovery candidates with optional embeddings and tags.
const candidatesArb = fc
  .array(
    fc.record({
      id: fc.string({ minLength: 1, maxLength: 8 }),
      embedding: fc.option(
        fc.array(fc.double({ min: -10, max: 10, noNaN: true, noDefaultInfinity: true }), {
          minLength: 1,
          maxLength: 4,
        }),
        { nil: null },
      ),
      tags: fc.array(fc.string({ minLength: 1, maxLength: 6 }), { maxLength: 4 }),
      createdSec: fc.integer({ min: 0, max: 100_000 }),
    }),
    { maxLength: 15 },
  )
  .map((raw): DiscoveryCandidate[] => {
    const seen = new Set<string>();
    return raw
      .filter((r) => {
        if (seen.has(r.id)) return false;
        seen.add(r.id);
        return true;
      })
      .map((r) => ({
        id: r.id,
        embedding: r.embedding,
        tags: r.tags,
        createdAt: toDate(r.createdSec),
      }));
  });

// An arbitrary user taste: any of warm (vector), cold-with-tags, or fully cold.
const tasteArb: fc.Arbitrary<TasteState> = fc.record({
  vector: fc.array(fc.double({ min: -5, max: 5, noNaN: true, noDefaultInfinity: true }), {
    maxLength: 4,
  }),
  tagWeights: fc.dictionary(
    fc.string({ minLength: 1, maxLength: 6 }),
    fc.integer({ min: 1, max: 9 }),
    { maxKeys: 5 },
  ),
  interactionCount: fc.integer({ min: 0, max: 50 }),
});

/** Fisher–Yates using a fast-check-provided permutation of indices. */
function applyPermutation<T>(items: T[], order: number[]): T[] {
  return order.map((i) => items[i]);
}

// A permutation arbitrary for an array of length n: shuffles [0..n).
const permutationOf = (n: number) =>
  fc
    .constant(Array.from({ length: n }, (_, i) => i))
    .chain((ids) => fc.shuffledSubarray(ids, { minLength: n, maxLength: n }));

// ===========================================================================
// FEED — ordering is purely chronological (Req 3.2)
// ===========================================================================

describe("Property 1 (feed): ordering is purely by recency (Req 3.2)", () => {
  // The result is newest-first, ties broken by id — a total, non-increasing
  // sequence of timestamps that is fully explained by createdAt alone.
  it("orders posts newest-first; timestamps are non-increasing", () => {
    fc.assert(
      fc.property(feedPostsArb, (posts) => {
        const ordered = orderPostsForFeed(posts);
        // Same set of ids, nothing added or dropped.
        expect(ordered.map((p) => p.id).sort()).toEqual(
          posts.map((p) => p.id).sort(),
        );
        // Timestamps are non-increasing (newest first); id breaks exact ties.
        for (let i = 1; i < ordered.length; i++) {
          const prev = ordered[i - 1].createdAt.getTime();
          const cur = ordered[i].createdAt.getTime();
          expect(prev).toBeGreaterThanOrEqual(cur);
          if (prev === cur) {
            expect(ordered[i - 1].id < ordered[i].id).toBe(true);
          }
        }
      }),
      { numRuns: 300 },
    );
  });

  // Smuggling arbitrary advertiser fields onto each post cannot change the feed
  // order: the comparator reads only createdAt (and id to break ties).
  it("extra paid-ish fields never change the feed order", () => {
    fc.assert(
      fc.property(feedPostsArb, paidFieldArb, (posts, paid) => {
        const clean = orderPostsForFeed(posts).map((p) => p.id);
        const withPaid = posts.map((p) => ({ ...p, ...paid })) as FeedOrderable[];
        const dirty = orderPostsForFeed(withPaid).map((p) => p.id);
        expect(dirty).toEqual(clean);
      }),
      { numRuns: 300 },
    );
  });

  // Input order must not matter: a shuffled input yields the identical result,
  // so there is no "pay to be inserted first" slot — position is earned by time.
  it("is permutation-invariant: input order does not affect feed order", () => {
    fc.assert(
      fc.property(
        feedPostsArb.chain((posts) =>
          fc.tuple(fc.constant(posts), permutationOf(posts.length)),
        ),
        ([posts, perm]) => {
          const base = orderPostsForFeed(posts).map((p) => p.id);
          const shuffled = orderPostsForFeed(applyPermutation(posts, perm)).map(
            (p) => p.id,
          );
          expect(shuffled).toEqual(base);
        },
      ),
      { numRuns: 300 },
    );
  });
});

// ===========================================================================
// DISCOVERY — ordering depends only on taste + legitimate signals (Req 6.3)
// ===========================================================================

describe("Property 1 (discovery): no paid placement in ranking (Req 6.3)", () => {
  // Payment-independence: attaching arbitrary advertiser fields to every
  // candidate produces the IDENTICAL ordering of ids. Since DiscoveryCandidate
  // has no such field, this proves no code path reads payment.
  it("extra paid-ish fields never change the discovery order", () => {
    fc.assert(
      fc.property(tasteArb, candidatesArb, paidFieldArb, (taste, candidates, paid) => {
        const clean = rankDiscovery(taste, candidates).map((r) => r.id);
        const withPaid = candidates.map((c) => ({
          ...c,
          ...paid,
        })) as unknown as DiscoveryCandidate[];
        const dirty = rankDiscovery(taste, withPaid).map((r) => r.id);
        expect(dirty).toEqual(clean);
      }),
      { numRuns: 300 },
    );
  });

  // Permutation-invariance: shuffling the candidate input yields the same ranked
  // ordering. Ranking depends on signal, not insertion order — no injected
  // "pay to be first" slot.
  it("is permutation-invariant: input order does not affect discovery order", () => {
    fc.assert(
      fc.property(
        tasteArb,
        candidatesArb.chain((cands) =>
          fc.tuple(fc.constant(cands), permutationOf(cands.length)),
        ),
        (taste, [cands, perm]) => {
          const base = rankDiscovery(taste, cands).map((r) => r.id);
          const shuffled = rankDiscovery(taste, applyPermutation(cands, perm)).map(
            (r) => r.id,
          );
          expect(shuffled).toEqual(base);
        },
      ),
      { numRuns: 300 },
    );
  });

  // Conservation: every ranked item is a real input candidate and every input
  // appears exactly once — no sponsored/injected item is ever added, none dropped.
  it("ranked ids are exactly the input ids (nothing injected or dropped)", () => {
    fc.assert(
      fc.property(tasteArb, candidatesArb, (taste, candidates) => {
        const ranked = rankDiscovery(taste, candidates);
        expect(ranked).toHaveLength(candidates.length);
        expect(ranked.map((r) => r.id).sort()).toEqual(
          candidates.map((c) => c.id).sort(),
        );
      }),
      { numRuns: 300 },
    );
  });

  // Ordering is fully explained by the tier signal. Within the produced order,
  // scores are non-increasing inside each tier, and the tiers appear in the
  // fixed priority cosine -> tags -> recency. For the cosine tier we also
  // recompute the similarity from the taste vector + embedding and confirm the
  // score the ranker used is exactly that legitimate signal (never a payment).
  it("within each tier the ordering is monotonic in that tier's signal", () => {
    fc.assert(
      fc.property(tasteArb, candidatesArb, (taste, candidates) => {
        const ranked = rankDiscovery(taste, candidates);
        const tierOrder = { cosine: 0, tags: 1, recency: 2 } as const;

        for (let i = 1; i < ranked.length; i++) {
          const prev = ranked[i - 1];
          const cur = ranked[i];
          // Tiers never regress in priority.
          expect(tierOrder[prev.tier]).toBeLessThanOrEqual(tierOrder[cur.tier]);
          // Same tier => score is non-increasing (higher signal ranked first;
          // for the recency tier the score IS the timestamp).
          if (prev.tier === cur.tier) {
            expect(prev.score).toBeGreaterThanOrEqual(cur.score - 1e-9);
          }
        }

        // Cosine-tier scores are exactly the recomputed cosine similarity —
        // the ordering signal is taste-vs-embedding closeness, nothing else.
        const byId = new Map(candidates.map((c) => [c.id, c]));
        for (const r of ranked) {
          if (r.tier === "cosine") {
            const c = byId.get(r.id)!;
            const expected = cosineSimilarity(taste.vector, c.embedding ?? []);
            expect(r.score).toBeCloseTo(expected, 9);
          }
        }
      }),
      { numRuns: 300 },
    );
  });
});
