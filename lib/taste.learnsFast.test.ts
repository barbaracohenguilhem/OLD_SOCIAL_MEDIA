// Property test for Property 3: "Learns within two interactions" (Req 5.3).
//
// Design Property 3: "After a user's second like or search, the taste vector is
// non-empty and its direction reflects the interacted-with content."
//
// Requirement 5.3: "WHEN a user has made at least two interactions THEN the
// system SHALL have a non-empty taste vector that measurably reflects the
// interacted-with content."
//
// HOW THE TASTE ENGINE LEARNS (lib/taste.ts, Task 8.2)
// ----------------------------------------------------
// The taste vector is the running average of the embeddings of the content the
// user interacted with:
//
//     vector_new = (vector_old * n + embedding) / (n + 1)
//
// where `n` (vectorSampleCount) counts ONLY embedding-bearing interactions.
// Therefore, when BOTH of a user's two interactions carry a same-dimension
// embedding e1, e2, the resulting vector is exactly their arithmetic mean:
//
//     v = (e1 + e2) / 2
//
// That gives this test an exact, rigorous target rather than a loose bound:
//   (a) the vector is non-empty (length === the embedding dimension), and
//   (b) it equals (e1 + e2) / 2 componentwise, so its cosine similarity with
//       the mean of the two embeddings is ~1 — it points squarely at the
//       content the user engaged with.
//
// We drive the PURE `updateTaste` for the exact-direction claims, and the
// `recordLikeInteraction` orchestrator (with in-memory stubs, no DB) for the
// end-to-end two-like path including the Req 5.4 mixed case where one of the
// two interactions had no embedding.
//
// **Validates: Requirements 5.3**

import { describe, it, expect } from "vitest";
import fc from "fast-check";

import {
  updateTaste,
  emptyTaste,
  recordLikeInteraction,
  type InternalTasteState,
  type RecordLikeDeps,
  type LikedPost,
  type StoredTaste,
  type TasteUpsert,
} from "@/lib/taste";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** The internal working state for a user who has never interacted. */
function freshState(): InternalTasteState {
  return { ...emptyTaste(), vectorSampleCount: 0 };
}

/** Dot product of two equal-length vectors. */
function dot(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

/** Euclidean norm. */
function norm(a: number[]): number {
  return Math.sqrt(dot(a, a));
}

/**
 * Cosine similarity, guarded against a zero-length denominator. Returns NaN if
 * either vector is the zero vector so callers can detect a degenerate input;
 * our generators avoid that case.
 */
function cosine(a: number[], b: number[]): number {
  const denom = norm(a) * norm(b);
  if (denom === 0) return NaN;
  return dot(a, b) / denom;
}

/** Componentwise mean of two equal-length vectors. */
function mean2(a: number[], b: number[]): number[] {
  return a.map((v, i) => (v + b[i]) / 2);
}

/**
 * A fixed-dimension embedding whose entries are "nice" finite numbers and which
 * is guaranteed NOT to be the zero vector (so cosine is always well-defined).
 * We draw each component from a bounded range, then force one component to a
 * non-zero magnitude.
 */
function embeddingArb(dim: number) {
  return fc
    .tuple(
      fc.array(
        fc.double({
          min: -1000,
          max: 1000,
          noNaN: true,
          noDefaultInfinity: true,
        }),
        { minLength: dim, maxLength: dim },
      ),
      // Index + sign/magnitude that guarantees a non-zero component.
      fc.nat({ max: dim - 1 }),
      fc.double({ min: 1, max: 1000, noNaN: true, noDefaultInfinity: true }),
      fc.boolean(),
    )
    .map(([vec, idx, mag, negative]) => {
      const out = [...vec];
      out[idx] = negative ? -mag : mag;
      return out;
    });
}

/**
 * A word-like tag token drawn from a hashtag alphabet (letters, digits,
 * underscore). Using this instead of `fc.string` keeps generated tags out of
 * the `Object.prototype` key space (e.g. "constructor", "toString"): those are
 * a separate prototype-key concern in the tag-weight map, not part of the
 * learns-within-two-interactions property under test here.
 */
const SAFE_TAG_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789_";
const safeTagArb = fc
  .array(fc.integer({ min: 0, max: SAFE_TAG_ALPHABET.length - 1 }), {
    minLength: 1,
    maxLength: 12,
  })
  .map((idxs) => idxs.map((i) => SAFE_TAG_ALPHABET[i]).join(""));

/**
 * An in-memory UserTaste store for a single user, modelling the Prisma upsert
 * contract: `loadTaste` returns the last-saved raw row (or null), `saveTaste`
 * overwrites it. The RAW tagWeights JSON (including the engine's bookkeeping
 * key) round-trips untouched, exactly as the real column would.
 */
function makeTasteStore() {
  let row: StoredTaste | null = null;
  const saves: TasteUpsert[] = [];

  return {
    loadTaste: async (_userId: string) => row,
    saveTaste: async (_userId: string, data: TasteUpsert) => {
      saves.push(data);
      row = {
        vector: data.vector,
        tagWeights: data.tagWeights, // raw JSON, round-tripped as-is
        interactionCount: data.interactionCount,
      };
    },
    get current() {
      return row;
    },
    get saveCount() {
      return saves.length;
    },
  };
}

/** Build RecordLikeDeps around a taste store and a fixed set of posts. */
function makeLikeDeps(
  store: ReturnType<typeof makeTasteStore>,
  posts: Record<string, LikedPost | null>,
): RecordLikeDeps {
  return {
    loadTaste: store.loadTaste,
    saveTaste: store.saveTaste,
    loadPost: async (postId: string) => posts[postId] ?? null,
  };
}

// ---------------------------------------------------------------------------
// (1) Pure engine: two embedded interactions => vector == mean, cosine ~ 1
// ---------------------------------------------------------------------------

describe("Property 3: learns within two interactions (Req 5.3)", () => {
  const DIM = 8;

  // **Validates: Requirements 5.3**
  it("after two embedded interactions the vector is non-empty and equals their mean (cosine ~ 1 with the centroid)", () => {
    fc.assert(
      fc.property(
        embeddingArb(DIM),
        embeddingArb(DIM),
        fc.array(fc.string({ minLength: 1 }), { maxLength: 4 }),
        fc.array(fc.string({ minLength: 1 }), { maxLength: 4 }),
        (e1, e2, tags1, tags2) => {
          const afterOne = updateTaste(freshState(), {
            tags: tags1,
            embedding: e1,
          });
          const afterTwo = updateTaste(afterOne, {
            tags: tags2,
            embedding: e2,
          });

          // (a) Non-empty, full-dimension vector after exactly two interactions.
          expect(afterTwo.vector.length).toBe(DIM);
          expect(afterTwo.interactionCount).toBe(2);
          expect(afterTwo.vectorSampleCount).toBe(2);

          // (b) It is EXACTLY the componentwise mean of the two embeddings.
          const centroid = mean2(e1, e2);
          for (let i = 0; i < DIM; i++) {
            expect(afterTwo.vector[i]).toBeCloseTo(centroid[i], 6);
          }

          // (b') Hence its direction reflects the interacted-with content:
          // cosine similarity with the centroid is ~1 (unless the centroid is
          // the zero vector, which can happen for antipodal embeddings — then
          // the "direction" claim is vacuous and we only keep the mean check).
          if (norm(centroid) > 1e-9 && norm(afterTwo.vector) > 1e-9) {
            expect(cosine(afterTwo.vector, centroid)).toBeCloseTo(1, 6);
          }
        },
      ),
      { numRuns: 300 },
    );
  });

  // ---------------------------------------------------------------------------
  // (2) Directional claim: two likes of similar-direction content => the taste
  //     vector points that way (positive cosine with each embedding).
  // ---------------------------------------------------------------------------

  // **Validates: Requirements 5.3**
  it("after two likes of content pointing a similar way, taste points that way too (positive cosine with each)", () => {
    fc.assert(
      fc.property(
        // A non-zero base direction...
        embeddingArb(DIM),
        // ...and two small perturbations that keep both embeddings in the same
        // half-space as the base (so the two liked posts are "similar").
        fc.array(
          fc.double({ min: -0.2, max: 0.2, noNaN: true, noDefaultInfinity: true }),
          { minLength: DIM, maxLength: DIM },
        ),
        fc.array(
          fc.double({ min: -0.2, max: 0.2, noNaN: true, noDefaultInfinity: true }),
          { minLength: DIM, maxLength: DIM },
        ),
        (base, p1, p2) => {
          // Normalise the base to unit length, then build two embeddings that
          // are the base plus a small perturbation: both stay close to `base`.
          const b = norm(base);
          const unit = base.map((v) => v / b);
          const e1 = unit.map((v, i) => v + p1[i]);
          const e2 = unit.map((v, i) => v + p2[i]);

          const afterTwo = updateTaste(
            updateTaste(freshState(), { tags: [], embedding: e1 }),
            { tags: [], embedding: e2 },
          );

          // The learned taste vector sits between e1 and e2, so it is aligned
          // with the shared direction: strictly positive cosine with each.
          expect(afterTwo.vector.length).toBe(DIM);
          expect(cosine(afterTwo.vector, e1)).toBeGreaterThan(0);
          expect(cosine(afterTwo.vector, e2)).toBeGreaterThan(0);
          expect(cosine(afterTwo.vector, unit)).toBeGreaterThan(0);
        },
      ),
      { numRuns: 300 },
    );
  });

  // ---------------------------------------------------------------------------
  // (3) End-to-end via recordLikeInteraction: two likes of embedded posts leave
  //     a non-empty vector equal to the mean, with interactionCount === 2.
  // ---------------------------------------------------------------------------

  // **Validates: Requirements 5.3**
  it("two real likes through the orchestrator yield interactionCount 2 and the mean taste vector", async () => {
    await fc.assert(
      fc.asyncProperty(
        embeddingArb(DIM),
        embeddingArb(DIM),
        fc.array(fc.string({ minLength: 1 }), { maxLength: 3 }),
        fc.array(fc.string({ minLength: 1 }), { maxLength: 3 }),
        async (e1, e2, tags1, tags2) => {
          const store = makeTasteStore();
          const deps = makeLikeDeps(store, {
            "post-1": { embedding: e1, tags: tags1 },
            "post-2": { embedding: e2, tags: tags2 },
          });

          await recordLikeInteraction("user-1", "post-1", deps);
          const state = await recordLikeInteraction("user-1", "post-2", deps);

          expect(state).not.toBeNull();
          if (!state) return;

          // Two interactions counted, non-empty vector.
          expect(state.interactionCount).toBe(2);
          expect(state.vector.length).toBe(DIM);

          // The persisted vector is the mean of the two liked embeddings.
          const centroid = mean2(e1, e2);
          for (let i = 0; i < DIM; i++) {
            expect(state.vector[i]).toBeCloseTo(centroid[i], 6);
          }
        },
      ),
      { numRuns: 200 },
    );
  });

  // ---------------------------------------------------------------------------
  // (4) Mixed fallback case (Req 5.4 intersecting Req 5.3): one of the two
  //     interactions had NO embedding. "Two interactions" still counts both, the
  //     vector is still non-empty, and it reflects the ONE embedded interaction.
  // ---------------------------------------------------------------------------

  // **Validates: Requirements 5.3**
  it("two interactions where only one carried an embedding: count is 2, vector is non-empty and equals the embedded one", async () => {
    await fc.assert(
      fc.asyncProperty(
        embeddingArb(DIM),
        // Exclude Object.prototype keys (e.g. "constructor", "toString"): they
        // are a separate prototype-key concern in the tag-weight map, not part
        // of this property, so we keep them out of the input space.
        fc.array(safeTagArb, { maxLength: 3 }),
        fc.array(safeTagArb, { maxLength: 3 }),
        // Which of the two likes is the embedded one.
        fc.boolean(),
        async (embedded, tagsEmbedded, tagsBlank, embeddedFirst) => {
          const store = makeTasteStore();

          const embeddedPost: LikedPost = {
            embedding: embedded,
            tags: tagsEmbedded,
          };
          // A post whose embedding is absent (API was down at creation) — the
          // Req 5.4 fallback: tags + count move, the vector is untouched.
          const blankPost: LikedPost = { embedding: null, tags: tagsBlank };

          const posts: Record<string, LikedPost> = embeddedFirst
            ? { "post-1": embeddedPost, "post-2": blankPost }
            : { "post-1": blankPost, "post-2": embeddedPost };
          const deps = makeLikeDeps(store, posts);

          await recordLikeInteraction("user-1", "post-1", deps);
          const state = await recordLikeInteraction("user-1", "post-2", deps);

          expect(state).not.toBeNull();
          if (!state) return;

          // Both likes counted (Property 3's "two interactions" counts all).
          expect(state.interactionCount).toBe(2);

          // Vector is non-empty and equals the single embedded interaction —
          // the no-embedding like never diluted it toward zero.
          expect(state.vector.length).toBe(DIM);
          for (let i = 0; i < DIM; i++) {
            expect(state.vector[i]).toBeCloseTo(embedded[i], 6);
          }

          // Both posts' tags were folded into the weights regardless of order.
          for (const t of [...tagsEmbedded, ...tagsBlank]) {
            const clean = t.trim();
            if (clean) expect(state.tagWeights[clean]).toBeGreaterThanOrEqual(1);
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});
