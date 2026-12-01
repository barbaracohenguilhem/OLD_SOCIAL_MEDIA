// Tests for the Discovery ranking engine (Task 9.1, Req 6.1 / 6.2 / 6.3).
//
// Covers:
//   - cosineSimilarity: correct values AND the zero-magnitude / mismatched /
//     empty guards (never NaN).
//   - rankDiscovery tiering: cosine for warm users, tag-weight overlap for cold
//     start / no-embedding posts, recency as the last-resort fallback.
//   - A property-style check that the ordering is deterministic and that the
//     candidate shape has no room for a paid-placement signal (a preview of the
//     structural guarantee Task 9.3's Property-1 test formalizes).
//
// Everything is in-memory; no database, no network.

import { describe, it, expect } from "vitest";
import fc from "fast-check";

import {
  cosineSimilarity,
  rankDiscovery,
  explainDiscoveryItem,
  type DiscoveryCandidate,
} from "@/lib/discovery";
import { emptyTaste, type TasteState } from "@/lib/taste";

// A fixed base date so recency ordering in tests is explicit.
const T0 = new Date("2010-01-01T00:00:00.000Z").getTime();
const at = (secondsAfterT0: number) => new Date(T0 + secondsAfterT0 * 1000);

function candidate(
  id: string,
  opts: Partial<DiscoveryCandidate> = {},
): DiscoveryCandidate {
  return {
    id,
    embedding: opts.embedding ?? null,
    tags: opts.tags ?? [],
    createdAt: opts.createdAt ?? at(0),
  };
}

// ---------------------------------------------------------------------------
// cosineSimilarity
// ---------------------------------------------------------------------------

describe("cosineSimilarity", () => {
  it("is 1 for identical-direction vectors and -1 for opposite", () => {
    expect(cosineSimilarity([1, 0], [2, 0])).toBeCloseTo(1, 10);
    expect(cosineSimilarity([1, 0], [-3, 0])).toBeCloseTo(-1, 10);
  });

  it("is 0 for orthogonal vectors", () => {
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0, 10);
  });

  it("returns 0 (never NaN) when either vector has zero magnitude", () => {
    expect(cosineSimilarity([0, 0], [1, 1])).toBe(0);
    expect(cosineSimilarity([1, 1], [0, 0])).toBe(0);
    expect(cosineSimilarity([0, 0], [0, 0])).toBe(0);
  });

  it("returns 0 for empty or mismatched-length vectors", () => {
    expect(cosineSimilarity([], [1])).toBe(0);
    expect(cosineSimilarity([1, 2], [1, 2, 3])).toBe(0);
  });

  // **Property-style: cosine is always a finite number in [-1, 1], never NaN.**
  it("always yields a finite value in [-1, 1] for any equal-length inputs", () => {
    fc.assert(
      fc.property(
        fc.array(fc.double({ min: -1000, max: 1000, noNaN: true, noDefaultInfinity: true }), {
          minLength: 1,
          maxLength: 8,
        }),
        fc.array(fc.double({ min: -1000, max: 1000, noNaN: true, noDefaultInfinity: true }), {
          minLength: 1,
          maxLength: 8,
        }),
        (a, b) => {
          // Only compare equal-length pairs (mismatched -> guarded 0).
          const n = Math.min(a.length, b.length);
          const sim = cosineSimilarity(a.slice(0, n), b.slice(0, n));
          expect(Number.isNaN(sim)).toBe(false);
          expect(sim).toBeGreaterThanOrEqual(-1 - 1e-9);
          expect(sim).toBeLessThanOrEqual(1 + 1e-9);
        },
      ),
      { numRuns: 300 },
    );
  });
});

// ---------------------------------------------------------------------------
// rankDiscovery — cosine tier (Req 6.1)
// ---------------------------------------------------------------------------

describe("rankDiscovery — cosine tier (Req 6.1)", () => {
  it("ranks posts closest to the taste vector first", () => {
    const taste: TasteState = {
      vector: [1, 0],
      tagWeights: {},
      interactionCount: 2,
    };
    const candidates = [
      candidate("far", { embedding: [-1, 0], createdAt: at(3) }),
      candidate("near", { embedding: [1, 0], createdAt: at(1) }),
      candidate("mid", { embedding: [1, 1], createdAt: at(2) }),
    ];
    const ranked = rankDiscovery(taste, candidates);
    expect(ranked.map((r) => r.id)).toEqual(["near", "mid", "far"]);
    expect(ranked.every((r) => r.tier === "cosine")).toBe(true);
  });

  it("falls a post to the tag tier when its embedding dimension mismatches", () => {
    const taste: TasteState = {
      vector: [1, 0],
      tagWeights: { sunset: 5 },
      interactionCount: 2,
    };
    const candidates = [
      candidate("cosine-post", { embedding: [1, 0], createdAt: at(1) }),
      // Wrong dimension: cannot be cosine-scored, but matches a weighted tag.
      candidate("tag-post", { embedding: [1, 2, 3], tags: ["sunset"], createdAt: at(2) }),
    ];
    const ranked = rankDiscovery(taste, candidates);
    expect(ranked[0]).toMatchObject({ id: "cosine-post", tier: "cosine" });
    expect(ranked[1]).toMatchObject({ id: "tag-post", tier: "tags" });
  });
});

// ---------------------------------------------------------------------------
// rankDiscovery — tag-weight tier (Req 6.2, cold start)
// ---------------------------------------------------------------------------

describe("rankDiscovery — tag-weight tier (Req 6.2)", () => {
  it("ranks cold-start users by tag-weight overlap (higher overlap first)", () => {
    // Cold start: empty vector, but tag weights from early interactions.
    const taste: TasteState = {
      vector: [],
      tagWeights: { sunset: 3, beach: 1 },
      interactionCount: 2,
    };
    const candidates = [
      candidate("none", { tags: ["city"], createdAt: at(3) }),
      candidate("both", { tags: ["sunset", "beach"], createdAt: at(1) }), // 3+1 = 4
      candidate("one", { tags: ["sunset"], createdAt: at(2) }), // 3
    ];
    const ranked = rankDiscovery(taste, candidates);
    expect(ranked.map((r) => r.id)).toEqual(["both", "one", "none"]);
    expect(ranked[0]).toMatchObject({ tier: "tags", score: 4 });
    expect(ranked[0].matchedTags.sort()).toEqual(["beach", "sunset"]);
    // "none" matched nothing -> recency fallback tier, placed last.
    expect(ranked[2]).toMatchObject({ id: "none", tier: "recency" });
  });
});

// ---------------------------------------------------------------------------
// rankDiscovery — recency fallback (fully cold start)
// ---------------------------------------------------------------------------

describe("rankDiscovery — recency fallback", () => {
  it("a brand-new user with no vector and no tag weights sees newest first", () => {
    const taste = emptyTaste(); // vector [], tagWeights {}, count 0
    const candidates = [
      candidate("old", { createdAt: at(1) }),
      candidate("newest", { createdAt: at(3) }),
      candidate("mid", { createdAt: at(2) }),
    ];
    const ranked = rankDiscovery(taste, candidates);
    expect(ranked.map((r) => r.id)).toEqual(["newest", "mid", "old"]);
    expect(ranked.every((r) => r.tier === "recency")).toBe(true);
  });

  it("never returns an empty grid when there are candidates", () => {
    const taste = emptyTaste();
    const ranked = rankDiscovery(taste, [candidate("a"), candidate("b")]);
    expect(ranked).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------
// Determinism + structural no-paid-placement preview (Req 6.3 / Property 1)
// ---------------------------------------------------------------------------

describe("rankDiscovery — determinism & no paid-placement surface", () => {
  it("is deterministic: same taste + candidates => same order", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            id: fc.string({ minLength: 1, maxLength: 6 }),
            tags: fc.array(fc.string({ minLength: 1, maxLength: 5 }), { maxLength: 3 }),
            createdSec: fc.integer({ min: 0, max: 10000 }),
          }),
          { maxLength: 12 },
        ),
        (raw) => {
          // Unique ids so ordering is well-defined.
          const seen = new Set<string>();
          const cands: DiscoveryCandidate[] = raw
            .filter((r) => {
              if (seen.has(r.id)) return false;
              seen.add(r.id);
              return true;
            })
            .map((r) => candidate(r.id, { tags: r.tags, createdAt: at(r.createdSec) }));
          const taste: TasteState = {
            vector: [],
            tagWeights: { a: 2, b: 1 },
            interactionCount: 1,
          };
          const first = rankDiscovery(taste, cands).map((r) => r.id);
          const second = rankDiscovery(taste, [...cands].reverse()).map((r) => r.id);
          // Input order must not change the result (stable, total ordering).
          expect(second).toEqual(first);
        },
      ),
      { numRuns: 200 },
    );
  });

  it("extra advertiser-like fields on candidates cannot change the ranking", () => {
    // The ranker reads only id/embedding/tags/createdAt. Even if a caller
    // smuggles a 'sponsored'/'bid' field onto the object, it is structurally
    // ignored — there is no code path that reads it (Property 1 preview).
    const taste: TasteState = { vector: [1, 0], tagWeights: {}, interactionCount: 2 };
    const clean = [
      candidate("a", { embedding: [1, 0], createdAt: at(1) }),
      candidate("b", { embedding: [0, 1], createdAt: at(2) }),
    ];
    const withPaid = clean.map((c, i) => ({
      ...c,
      // Advertiser-like fields deliberately smuggled onto the object. They are
      // not part of DiscoveryCandidate, so the ranker cannot read them.
      sponsored: true,
      bid: 1000 * (i + 1),
    })) as unknown as DiscoveryCandidate[];

    expect(rankDiscovery(taste, withPaid).map((r) => r.id)).toEqual(
      rankDiscovery(taste, clean).map((r) => r.id),
    );
  });
});

// ---------------------------------------------------------------------------
// explainDiscoveryItem — per-item "Why this?" (Task 9.2, Req 6.4)
// ---------------------------------------------------------------------------

describe("explainDiscoveryItem — per-item explainability (Req 6.4)", () => {
  const warmTaste: TasteState = {
    vector: [1, 0],
    tagWeights: { sunset: 3, beach: 1 },
    interactionCount: 5,
  };

  it("cosine tier: explains similarity to what the user has liked/searched", () => {
    const e = explainDiscoveryItem({ tier: "cosine", matchedTags: [] }, warmTaste);
    expect(e.tier).toBe("cosine");
    expect(e.reason.length).toBeGreaterThan(0);
    expect(e.reason.toLowerCase()).toContain("liked");
  });

  it("tags tier: names the specific matched tags the user engaged with", () => {
    const e = explainDiscoveryItem(
      { tier: "tags", matchedTags: ["sunset", "beach"] },
      warmTaste,
    );
    expect(e.reason).toContain("#sunset");
    expect(e.reason).toContain("#beach");
    expect(e.matchedTags).toEqual(["sunset", "beach"]);
  });

  it("recency tier: gives an honest cold-start reason inviting interaction", () => {
    const e = explainDiscoveryItem(
      { tier: "recency", matchedTags: [] },
      emptyTaste(),
    );
    expect(e.reason.toLowerCase()).toContain("just getting started");
    expect(e.reason.length).toBeGreaterThan(0);
  });

  it("always surfaces the honest no-ads truth, never a paid signal", () => {
    for (const tier of ["cosine", "tags", "recency"] as const) {
      const e = explainDiscoveryItem({ tier, matchedTags: [] }, warmTaste);
      expect(e.noAds).toBe(true);
      expect(e.noAdsReason.length).toBeGreaterThan(0);
      expect(e.noAdsReason.toLowerCase()).toContain("no one paid");
    }
  });

  // Every ranked item, whatever its tier, must yield a non-empty reason — a
  // preview of Property 6 (Task 9.4's formal assertion).
  it("yields a non-empty reason for every ranked item (Property 6 preview)", () => {
    fc.assert(
      fc.property(
        fc.record({
          vector: fc.array(fc.double({ min: -5, max: 5, noNaN: true }), { maxLength: 4 }),
          tagWeights: fc.dictionary(
            fc.string({ minLength: 1, maxLength: 5 }),
            fc.integer({ min: 1, max: 9 }),
            { maxKeys: 4 },
          ),
          interactionCount: fc.integer({ min: 0, max: 50 }),
        }),
        fc.record({
          tier: fc.constantFrom("cosine", "tags", "recency"),
          matchedTags: fc.array(fc.string({ minLength: 1, maxLength: 5 }), { maxLength: 3 }),
        }),
        (taste, ranked) => {
          const e = explainDiscoveryItem(
            ranked as { tier: "cosine" | "tags" | "recency"; matchedTags: string[] },
            taste as TasteState,
          );
          expect(typeof e.reason).toBe("string");
          expect(e.reason.trim().length).toBeGreaterThan(0);
          expect(e.noAds).toBe(true);
        },
      ),
      { numRuns: 200 },
    );
  });
});
