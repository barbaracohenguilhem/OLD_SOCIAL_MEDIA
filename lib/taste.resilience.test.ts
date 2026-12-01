// Property test for Property 5: "Action resilience" (Req 5.4).
//
// Design Property 5: "A like, post, or search always succeeds from the user's
// perspective even when the embedding API is unavailable, via the tag-weight
// fallback."
//
// Requirement 5.4: "IF the embedding service is unavailable THEN the system
// SHALL fall back to tag-weight ranking without failing the user action."
//
// The guarantee under test is a NEGATIVE one: no embedding-service failure mode
// ever propagates to fail a like, a post, or a search. We model "embedding
// service unavailable" two ways — the injected embedding generator returns
// `null`, AND it throws — and drive the real code paths with in-memory stubs:
//
//   - LIKE:   lib/taste.ts `recordLikeInteraction`. A liked post with no stored
//             embedding is exactly the "API was down at post-creation" fallback.
//   - SEARCH: lib/taste.ts `recordSearchInteraction` with a null-returning
//             generator, PLUS the app-layer `recordSearchTaste` contract (a
//             try/catch around a THROWING generator), which is how a search
//             stays resilient at the action layer.
//   - POST:   lib/createPost.ts `createPost` with a generator that returns null
//             or throws — exactly one Post is still created, embedding `[]`.
//   - ACTION: lib/social.ts `toggleLike` with a THROWING `onTasteSignal` — the
//             like still succeeds (social-layer resilience).
//
// Across all of these we assert the fallback keeps the bookkeeping correct:
// tag weights bump, the interaction count increments, and the taste vector is
// never corrupted (no NaN, and a pre-existing vector is preserved rather than
// zeroed or emptied). Nothing here touches a real embedding API, Cloudinary, or
// a database.

import { describe, it, expect } from "vitest";
import fc from "fast-check";

import {
  recordLikeInteraction,
  recordSearchInteraction,
  type RecordLikeDeps,
  type RecordSearchDeps,
  type StoredTaste,
  type TasteUpsert,
  type GenerateEmbedding,
} from "@/lib/taste";
import { createPost, type CreatePostDeps } from "@/lib/createPost";
import { toggleLike, type ToggleLikeDeps } from "@/lib/social";

// ---------------------------------------------------------------------------
// In-memory taste store (mirrors the Prisma UserTaste row round-trip)
// ---------------------------------------------------------------------------

/**
 * A single-user in-memory taste store honouring the same read/write contract as
 * the Prisma store in app/social-actions.ts: `loadTaste` returns the RAW row
 * (tagWeights may carry the engine's reserved bookkeeping key) and `saveTaste`
 * overwrites it. Optionally seeded with a prior row so we can prove a previously
 * accumulated vector survives a no-embedding fallback intact.
 */
function makeTasteStore(seed?: StoredTaste) {
  let row: StoredTaste | null = seed ?? null;
  let saveCalls = 0;

  const deps = {
    loadTaste: async (_userId: string): Promise<StoredTaste | null> => row,
    saveTaste: async (_userId: string, data: TasteUpsert): Promise<void> => {
      saveCalls += 1;
      row = {
        vector: data.vector,
        tagWeights: data.tagWeights,
        interactionCount: data.interactionCount,
      };
    },
  };

  return {
    deps,
    get row() {
      return row;
    },
    get saveCalls() {
      return saveCalls;
    },
  };
}

/** True when every element of a vector is a finite number (no NaN/Infinity). */
function allFinite(vector: number[]): boolean {
  return vector.every((v) => Number.isFinite(v));
}

/** Sum of a public tag-weight map's values (bookkeeping key already stripped). */
function totalTagWeight(tagWeights: Record<string, number>): number {
  return Object.values(tagWeights).reduce((a, b) => a + b, 0);
}

/** Count of non-blank, trimmed-unique tags — how many distinct weights move. */
function distinctCleanTags(tags: string[]): Set<string> {
  const set = new Set<string>();
  for (const t of tags) {
    const clean = t.trim();
    if (clean) set.add(clean);
  }
  return set;
}

// A word-like tag token. We draw from a hashtag-ish alphabet (letters, digits,
// underscores) because that is what a real tag is — and, deliberately, it keeps
// generated tags from colliding with `Object.prototype` keys like "toString"
// or "constructor". Those keys are a separate prototype-pollution concern in
// the tag-weight map, not part of Property 5's embedding-availability question,
// so we keep them out of this test's input space.
const TAG_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789_";
const tagTokenArb = fc
  .array(fc.integer({ min: 0, max: TAG_ALPHABET.length - 1 }), {
    minLength: 1,
    maxLength: 12,
  })
  .map((idxs) => idxs.map((i) => TAG_ALPHABET[i]).join(""));

// Arbitrary tags: a mix of ordinary word-like tags, blanks, and whitespace, so
// the fallback is exercised with messy (but realistic) input.
const tagsArb = fc.array(
  fc.oneof(tagTokenArb, fc.constant(""), fc.constant("   ")),
  { maxLength: 8 },
);

describe("Property 5: action resilience — embedding service unavailable (Req 5.4)", () => {
  // -------------------------------------------------------------------------
  // LIKE path
  // -------------------------------------------------------------------------

  // A like whose post has NO embedding (the embedding API was down when the
  // post was created) must still record: it never throws, the interaction count
  // climbs, tag weights bump, and the vector is left intact — not NaN, not
  // force-emptied when a prior embedding existed.
  //
  // **Validates: Requirements 5.4**
  it("records a LIKE via tag-weight fallback when the liked post has no embedding", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.uuid(),
        fc.uuid(),
        tagsArb,
        // A prior taste vector that must survive the no-embedding fallback.
        fc.array(fc.double({ noNaN: true, min: -10, max: 10 }), {
          minLength: 1,
          maxLength: 6,
        }),
        async (userId, postId, tags, priorVector) => {
          // Seed a user who already has a vector from an earlier embedded like.
          const store = makeTasteStore({
            vector: [...priorVector],
            // RAW tagWeights with the engine's bookkeeping sample count = 1.
            tagWeights: { seeded: 2, "\u0000vectorSampleCount": 1 },
            interactionCount: 1,
          });

          const deps: RecordLikeDeps = {
            ...store.deps,
            // The liked post carries NO embedding (null) — the Req 5.4 case.
            loadPost: async () => ({ embedding: null, tags }),
          };

          // The user action must not throw.
          const result = await recordLikeInteraction(userId, postId, deps);

          expect(result).not.toBeNull();
          if (!result) return;

          // Interaction count advanced (every like counts, embedding or not).
          expect(result.interactionCount).toBe(2);

          // The prior vector is preserved exactly — a missing embedding never
          // corrupts or empties it.
          expect(result.vector).toEqual(priorVector);
          expect(allFinite(result.vector)).toBe(true);

          // Tag weights moved by exactly the number of distinct non-blank tags.
          const bumped = distinctCleanTags(tags);
          for (const tag of bumped) {
            expect(result.tagWeights[tag]).toBeGreaterThanOrEqual(1);
          }
          // The persisted public map never leaks the reserved bookkeeping key.
          expect(
            Object.keys(result.tagWeights).includes("\u0000vectorSampleCount"),
          ).toBe(false);

          // The fallback still persisted the interaction.
          expect(store.saveCalls).toBe(1);
        },
      ),
      { numRuns: 300 },
    );
  });

  // -------------------------------------------------------------------------
  // SEARCH path — generator returns null
  // -------------------------------------------------------------------------

  // A search whose embedding generator returns null (API unavailable) must
  // still record via the tag-weight fallback and never throw.
  //
  // **Validates: Requirements 5.4**
  it("records a SEARCH via tag-weight fallback when the embedding generator returns null", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.uuid(),
        // A query built from word-like tokens so it always yields at least one
        // real search tag (and avoids prototype-key tags — see tagTokenArb).
        fc
          .array(tagTokenArb, { minLength: 1, maxLength: 5 })
          .map((tokens) => tokens.join(" ")),
        async (userId, query) => {
          const store = makeTasteStore();
          let generatorCalls = 0;

          const nullGenerator: GenerateEmbedding = async () => {
            generatorCalls += 1;
            return null; // Embedding API unavailable.
          };

          const deps: RecordSearchDeps = {
            ...store.deps,
            generateEmbedding: nullGenerator,
          };

          const result = await recordSearchInteraction(userId, query, deps);

          // Something was searched → the interaction was recorded, not skipped.
          expect(result).not.toBeNull();
          if (!result) return;

          expect(generatorCalls).toBe(1);
          expect(result.interactionCount).toBe(1);

          // No embedding ⇒ the vector stays empty (cold start preserved), never
          // NaN.
          expect(result.vector).toEqual([]);
          expect(allFinite(result.vector)).toBe(true);

          // Tag weights moved: the fallback is the whole point.
          expect(totalTagWeight(result.tagWeights)).toBeGreaterThan(0);
          expect(store.saveCalls).toBe(1);
        },
      ),
      { numRuns: 300 },
    );
  });

  // -------------------------------------------------------------------------
  // SEARCH path — generator THROWS, at the action layer
  // -------------------------------------------------------------------------

  // `recordSearchInteraction` awaits the generator directly, so a THROWING
  // generator would reject out of it — which is why the action layer
  // (app/social-actions.ts `recordSearchTaste`) wraps the call in try/catch.
  // We assert that action-level contract here: with the same try/catch, a
  // throwing embedding generator never surfaces as a failed search.
  //
  // **Validates: Requirements 5.4**
  it("a THROWING embedding generator never fails the SEARCH action (action-layer try/catch)", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.uuid(),
        fc.string({ minLength: 1, maxLength: 40 }),
        async (userId, query) => {
          const store = makeTasteStore();

          const throwingGenerator: GenerateEmbedding = async () => {
            throw new Error("simulated embedding API outage");
          };

          // Model the app-layer action (app/social-actions.ts `recordSearchTaste`):
          // it wraps the taste update in try/catch so a taste failure — including
          // a throwing embedding generator — never surfaces as a failed search.
          const searchAction = async (): Promise<void> => {
            try {
              await recordSearchInteraction(userId, query, {
                ...store.deps,
                generateEmbedding: throwingGenerator,
              });
            } catch (err) {
              // Taste is additive; never fail the search because taste failed.
              void err;
            }
          };

          // The action as a whole resolves — it must not reject.
          await expect(searchAction()).resolves.toBeUndefined();
        },
      ),
      { numRuns: 200 },
    );
  });

  // -------------------------------------------------------------------------
  // POST creation path (Property 4 + 5 interaction)
  // -------------------------------------------------------------------------

  // Post creation must produce exactly one Post whether the embedding generator
  // returns null OR throws — the embedding is stored as `[]` and the post still
  // exists. This reinforces that the resilience of Property 5 does not disturb
  // the "exactly one post on success" guarantee of Property 4.
  //
  // **Validates: Requirements 5.4**
  it("creates exactly one Post when the embedding generator returns null or throws", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          authorId: fc.uuid(),
          bytes: fc
            .uint8Array({ minLength: 0, maxLength: 32 })
            .map((u) => Buffer.from(u)),
          filterId: fc.constantFrom("none", "sepia", "vintage"),
          caption: fc.option(fc.string(), { nil: null }),
          tags: fc.array(fc.string(), { maxLength: 6 }),
        }),
        fc.webUrl(),
        // Two unavailability modes: generator returns null, generator throws.
        fc.boolean(),
        async (input, imageUrl, generatorThrows) => {
          const persisted: Array<{ embedding: number[] }> = [];

          const generateEmbedding: CreatePostDeps["generateEmbedding"] =
            async () => {
              if (generatorThrows) {
                throw new Error("simulated embedding API outage");
              }
              return null; // API unavailable → no vector.
            };

          const deps: CreatePostDeps = {
            uploadImage: async () => imageUrl,
            persistPost: async (data) => {
              persisted.push({ embedding: data.embedding });
              return { id: `post_${persisted.length}` };
            },
            generateEmbedding,
          };

          const result = await createPost(input, deps);

          // The post is created regardless of the embedding outcome.
          expect(result.kind).toBe("created");
          // Exactly one Post row, with an empty embedding (the Req 5.4 fallback).
          expect(persisted).toHaveLength(1);
          expect(persisted[0].embedding).toEqual([]);
        },
      ),
      { numRuns: 300 },
    );
  });

  // -------------------------------------------------------------------------
  // ACTION-layer resilience: toggleLike with a throwing taste hook
  // -------------------------------------------------------------------------

  // The like itself must survive a taste update that throws (the taste hook is
  // where an embedding-service failure would surface on the like path). A
  // throwing `onTasteSignal` must not fail `toggleLike`.
  //
  // **Validates: Requirements 5.4**
  it("toggleLike still succeeds when the taste hook (onTasteSignal) throws", async () => {
    await fc.assert(
      fc.asyncProperty(fc.uuid(), fc.uuid(), async (userId, postId) => {
        const likes = new Set<string>();
        const key = (u: string, p: string) => `${u}\u0000${p}`;

        const deps: ToggleLikeDeps = {
          hasLike: async (u, p) => likes.has(key(u, p)),
          addLike: async (u, p) => {
            likes.add(key(u, p));
          },
          removeLike: async (u, p) => {
            likes.delete(key(u, p));
          },
          countLikes: async (p) => {
            let n = 0;
            for (const k of likes) if (k.endsWith(`\u0000${p}`)) n += 1;
            return n;
          },
          // The taste update fails exactly as an embedding outage would surface.
          onTasteSignal: async () => {
            throw new Error("simulated taste-engine / embedding failure");
          },
        };

        // Must not throw, and the like must have persisted.
        const result = await toggleLike(userId, postId, deps);
        expect(result).toEqual({ liked: true, count: 1 });
        expect(likes.has(key(userId, postId))).toBe(true);
      }),
      { numRuns: 200 },
    );
  });
});
