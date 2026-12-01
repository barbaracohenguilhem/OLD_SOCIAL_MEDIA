// Property 6: Explainability (Task 9.4).
//
// **Validates: Requirements 6.4, 7.2**
//
// Property 6 (design.md): "For any discovery item, the system can name the
// specific user interaction(s) that caused it to surface."
//
// Req 6.4: the system can explain, in plain language, which of the user's OWN
// interactions caused an item to surface.
// Req 7.2: a Discovery item offers a "Why this?" explanation AND states that no
// one paid for the placement.
//
// This test drives the REAL pipeline a Discovery item goes through — first
// `rankDiscovery(taste, candidates)` to decide which tier surfaced each item,
// then `explainDiscoveryItem(ranked, taste)` to produce its "Why this?" text —
// over arbitrary taste states and candidate post sets. It asserts, for EVERY
// surfaced item, that:
//
//   (a) the reason is a non-empty, plain-language string (Req 6.4 / 7.2);
//   (b) the named cause is CONSISTENT with the tier that actually surfaced it,
//       so the explanation is truthful, not just non-empty:
//         - tags:    matchedTags is non-empty and ⊆ (user's weighted tags ∩
//                    post tags); every named tag genuinely caused the item, and
//                    the reason text names each of those tags;
//         - cosine:  the user has a non-empty taste vector, so attributing the
//                    item to prior likes/searches is honest; the reason says so;
//         - recency: an honest cold-start line that does NOT falsely claim any
//                    specific tag (no "#...") or prior like caused it;
//   (c) the "no one paid" truth is exposed on every item and every tier:
//       noAds === true and noAdsReason is a non-empty string naming no
//       payment / ads (Req 7.2).
//
// Generators span all three tiers deliberately: cold-start tastes (empty vector
// + empty tag weights), tag-only tastes (weights but empty vector), and full
// tastes (non-empty vector), crossed with candidate posts carrying varied
// embeddings and tags — including some posts sharing the user's weighted tags
// and some sharing none. Zero / zero-magnitude vectors are allowed (the ranker
// guards them) but we also inject clearly non-degenerate cases so the cosine
// tier is genuinely exercised.
//
// Pure, in-memory: no database, no network, no clock (candidate createdAt is
// injected). Mirrors the dependency-injection style of lib/discovery.test.ts.

import { describe, it, expect } from "vitest";
import fc from "fast-check";

import {
  rankDiscovery,
  explainDiscoveryItem,
  type DiscoveryCandidate,
  type RankedCandidate,
} from "@/lib/discovery";
import type { TasteState } from "@/lib/taste";

// A fixed base date so candidate recency is explicit and deterministic.
const T0 = new Date("2010-01-01T00:00:00.000Z").getTime();
const at = (secondsAfterT0: number) => new Date(T0 + secondsAfterT0 * 1000);

// Tags drawn from a small shared pool so the user's weighted tags and the
// posts' tags OVERLAP often enough to exercise the tag tier (a disjoint random
// alphabet would almost never match).
const TAG_POOL = ["sunset", "beach", "city", "forest", "ocean", "mountain"];
const tagArb = fc.constantFrom(...TAG_POOL);

/**
 * A taste state spanning all three Discovery tiers:
 *   - cold start: empty vector AND empty tag weights -> recency tier;
 *   - tag-only:   empty vector, some positive tag weights -> tags tier;
 *   - full:       a non-empty vector (sometimes zero-magnitude, which the
 *                 ranker guards) -> cosine tier for same-dimension embeddings.
 * `dim` is threaded out so candidate embeddings can be generated at a matching
 * dimension (the cosine tier requires equal lengths).
 */
const tasteArb: fc.Arbitrary<{ taste: TasteState; dim: number }> = fc
  .record({
    // 0 => cold start / tag-only (empty vector); >0 => full taste vector.
    dim: fc.integer({ min: 0, max: 4 }),
    // Non-degenerate base so many generated vectors have real magnitude; the
    // ranker still copes with the all-zero case we also allow via the component.
    vectorValues: fc.array(fc.double({ min: -5, max: 5, noNaN: true }), {
      maxLength: 4,
    }),
    tagWeights: fc.dictionary(tagArb, fc.integer({ min: 1, max: 9 }), {
      maxKeys: TAG_POOL.length,
    }),
    interactionCount: fc.integer({ min: 0, max: 50 }),
  })
  .map(({ dim, vectorValues, tagWeights, interactionCount }) => {
    const vector = dim === 0 ? [] : vectorValues.slice(0, dim);
    // If dim>0 but vectorValues was shorter, pad so the vector truly has `dim`
    // entries (keeps the cosine dimension check meaningful).
    while (dim > 0 && vector.length < dim) vector.push(1);
    return {
      taste: { vector, tagWeights, interactionCount } as TasteState,
      dim: vector.length,
    };
  });

/** A candidate post generator whose embedding dimension tracks the taste `dim`. */
function candidateArb(dim: number): fc.Arbitrary<DiscoveryCandidate> {
  // Embedding is one of: null (no embedding), same-dimension vector (cosine
  // eligible when the user has a vector), or a mismatched-dimension vector
  // (forced down to the tag/recency tiers). This spreads items across tiers.
  const embeddingArb: fc.Arbitrary<number[] | null> = fc.oneof(
    fc.constant<number[] | null>(null),
    dim > 0
      ? fc.array(fc.double({ min: -5, max: 5, noNaN: true }), {
          minLength: dim,
          maxLength: dim,
        })
      : fc.constant<number[] | null>(null),
    // Mismatched dimension (dim+1), never cosine-eligible.
    fc.array(fc.double({ min: -5, max: 5, noNaN: true }), {
      minLength: dim + 1,
      maxLength: dim + 1,
    }),
  );

  return fc.record({
    id: fc.string({ minLength: 1, maxLength: 8 }),
    embedding: embeddingArb,
    tags: fc.array(tagArb, { maxLength: 4 }),
    createdSec: fc.integer({ min: 0, max: 100000 }),
  }).map((r) => ({
    id: r.id,
    embedding: r.embedding,
    tags: r.tags,
    createdAt: at(r.createdSec),
  }));
}

/** Give every candidate a unique id so the ranked order is well-defined. */
function uniqueById(cands: DiscoveryCandidate[]): DiscoveryCandidate[] {
  const seen = new Set<string>();
  const out: DiscoveryCandidate[] = [];
  for (let i = 0; i < cands.length; i++) {
    const c = cands[i];
    const id = seen.has(c.id) ? `${c.id}-${i}` : c.id;
    seen.add(id);
    out.push({ ...c, id });
  }
  return out;
}

/** The user's tags with a positive weight — the only tags that can cause a "tags" item. */
function positivelyWeightedTags(taste: TasteState): Set<string> {
  const out = new Set<string>();
  for (const [tag, w] of Object.entries(taste.tagWeights ?? {})) {
    if (typeof w === "number" && w > 0) out.add(tag.trim());
  }
  return out;
}

describe("Property 6: Explainability (Req 6.4, 7.2)", () => {
  it("every surfaced Discovery item yields a truthful, non-empty, ad-free reason", () => {
    fc.assert(
      fc.property(
        tasteArb.chain(({ taste, dim }) =>
          fc
            .array(candidateArb(dim), { minLength: 1, maxLength: 12 })
            .map((cands) => ({ taste, candidates: uniqueById(cands) })),
        ),
        ({ taste, candidates }) => {
          const ranked: RankedCandidate[] = rankDiscovery(taste, candidates);

          // The ranking must surface every candidate (never drop items) so each
          // one can be explained — Discovery explains what it shows.
          expect(ranked).toHaveLength(candidates.length);

          const weightedTags = positivelyWeightedTags(taste);
          const postTagsById = new Map(
            candidates.map((c) => [c.id, new Set(c.tags.map((t) => t.trim()))]),
          );

          for (const item of ranked) {
            const e = explainDiscoveryItem(item, taste);

            // (a) Plain-language, non-empty reason for EVERY item (Req 6.4).
            expect(typeof e.reason).toBe("string");
            expect(e.reason.trim().length).toBeGreaterThan(0);
            expect(e.tier).toBe(item.tier);

            // (c) The "no one paid" truth, on every item and every tier (Req 7.2).
            expect(e.noAds).toBe(true);
            expect(typeof e.noAdsReason).toBe("string");
            expect(e.noAdsReason.trim().length).toBeGreaterThan(0);
            const noAdsLower = e.noAdsReason.toLowerCase();
            expect(
              noAdsLower.includes("no one paid") ||
                noAdsLower.includes("no ads"),
            ).toBe(true);

            // (b) The named cause is CONSISTENT with the surfacing tier.
            const reasonLower = e.reason.toLowerCase();
            const postTags = postTagsById.get(item.id) ?? new Set<string>();

            if (item.tier === "tags") {
              // The tag tier fires only on a genuine overlap, so matchedTags
              // must be non-empty and every named tag must be one the user
              // actually weighted AND that is present on the post — i.e. the
              // named interaction genuinely caused the item.
              expect(e.matchedTags.length).toBeGreaterThan(0);
              for (const tag of e.matchedTags) {
                expect(weightedTags.has(tag)).toBe(true); // user's own signal
                expect(postTags.has(tag)).toBe(true); // present on the post
                // The reason names the specific causing tag (honest attribution).
                expect(e.reason).toContain(`#${tag}`);
              }
            } else if (item.tier === "cosine") {
              // Cosine only fires when the user has a usable taste vector, so
              // attributing the item to prior likes/searches is truthful.
              expect(taste.vector.length).toBeGreaterThan(0);
              // The reason speaks to that taste history, not to a bare tag.
              expect(reasonLower).toContain("liked");
              // Cosine items carry no matched tags (they're vector-scored).
              expect(e.matchedTags).toEqual([]);
            } else {
              // recency / cold start: an honest "we don't know your taste yet"
              // line. It must NOT falsely claim a specific tag or like caused
              // the item — no "#tag" attribution in the reason.
              expect(item.tier).toBe("recency");
              expect(reasonLower).toContain("just getting started");
              expect(e.reason).not.toContain("#");
              expect(e.matchedTags).toEqual([]);
            }
          }
        },
      ),
      { numRuns: 300 },
    );
  });

  // A focused companion: with a full taste vector and same-dimension embeddings,
  // the cosine tier is actually reached (guards against a generator that only
  // ever exercises the tag/recency tiers and makes the property vacuous there).
  it("exercises the cosine tier with a real taste vector (coverage guard)", () => {
    const taste: TasteState = {
      vector: [1, 0, 0],
      tagWeights: { sunset: 4 },
      interactionCount: 6,
    };
    const candidates: DiscoveryCandidate[] = [
      { id: "near", embedding: [1, 0, 0], tags: [], createdAt: at(1) },
      { id: "tagged", embedding: [9, 9, 9, 9], tags: ["sunset"], createdAt: at(2) },
      { id: "cold", embedding: null, tags: ["unweighted"], createdAt: at(3) },
    ];
    const ranked = rankDiscovery(taste, candidates);
    const byId = new Map(ranked.map((r) => [r.id, r]));

    // Confirm the three tiers are all represented in this one case.
    expect(byId.get("near")?.tier).toBe("cosine");
    expect(byId.get("tagged")?.tier).toBe("tags");
    expect(byId.get("cold")?.tier).toBe("recency");

    const cosine = explainDiscoveryItem(byId.get("near")!, taste);
    expect(cosine.reason.toLowerCase()).toContain("liked");
    expect(cosine.noAds).toBe(true);

    const tags = explainDiscoveryItem(byId.get("tagged")!, taste);
    expect(tags.reason).toContain("#sunset");
    expect(tags.matchedTags).toEqual(["sunset"]);

    const recency = explainDiscoveryItem(byId.get("cold")!, taste);
    expect(recency.reason.toLowerCase()).toContain("just getting started");
    expect(recency.reason).not.toContain("#");
  });
});
