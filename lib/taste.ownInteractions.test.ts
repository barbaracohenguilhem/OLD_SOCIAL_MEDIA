// Property 2: Taste from own interactions only (Task 8.3).
//
// **Validates: Requirements 5.2**
//
// Design Property 2: "A user's taste vector is a pure function of that same
// user's likes and searches. No other user's or advertiser's data influences
// it."
//
// How this file proves it
// -----------------------
// The taste engine (lib/taste.ts) is scoped to a single `userId`: each
// orchestrator reads exactly one user's row via `loadTaste(userId)` and writes
// exactly that row via `saveTaste(userId, ...)`. To prove isolation, we run a
// SHARED in-memory store keyed by userId — the same store every user's
// interactions are recorded through, so cross-user writes really are visible in
// the store — and assert that whatever OTHER users do, interleaved in any
// order, the target user U's final row is byte-for-byte identical to running
// U's interactions alone against a private store.
//
// We also show the structural half of the claim: the `TasteInteraction` type
// (and therefore every code path into `updateTaste`) carries only `tags` and an
// optional `embedding`. There is no advertiser / payment / "promoted" field for
// a paid signal to enter through — the update is a pure function of exactly
// those two own-interaction inputs.
//
// Everything is in-memory: no database, no network, no embedding API.

import { describe, it, expect } from "vitest";
import fc from "fast-check";

import {
  updateTaste,
  emptyTaste,
  recordLikeInteraction,
  recordSearchInteraction,
  type InternalTasteState,
  type TasteInteraction,
  type TasteState,
  type StoredTaste,
  type TasteUpsert,
  type LikedPost,
} from "@/lib/taste";

// ---------------------------------------------------------------------------
// A shared, multi-user in-memory taste store keyed by userId.
//
// This mirrors the real UserTaste table: ONE row per userId, upserted on the
// unique userId. Because every user's interactions go through the same store
// instance, any failure to scope by userId (a cross-user read or write) would
// be observable here — U's row would change when another user acted.
// ---------------------------------------------------------------------------

function makeSharedTasteStore() {
  const rows = new Map<string, StoredTaste>();
  const loadCalls: string[] = [];
  const saveCalls: string[] = [];

  return {
    loadTaste: async (userId: string): Promise<StoredTaste | null> => {
      loadCalls.push(userId);
      const row = rows.get(userId);
      // Return a defensive copy so callers can't mutate stored state in place.
      return row
        ? {
            vector: [...row.vector],
            tagWeights: structuredClone(row.tagWeights),
            interactionCount: row.interactionCount,
          }
        : null;
    },
    saveTaste: async (userId: string, data: TasteUpsert): Promise<void> => {
      saveCalls.push(userId);
      rows.set(userId, {
        vector: [...data.vector],
        tagWeights: structuredClone(data.tagWeights),
        interactionCount: data.interactionCount,
      });
    },
    /** The RAW persisted row for a user (includes bookkeeping key), or null. */
    raw: (userId: string): StoredTaste | null => rows.get(userId) ?? null,
    loadCalls,
    saveCalls,
  };
}

// ---------------------------------------------------------------------------
// A like store: posts live in a shared catalogue keyed by postId. The post a
// user likes carries its own embedding + tags (generated at post creation),
// exactly like the real `loadPost`.
// ---------------------------------------------------------------------------

function makePostCatalogue(posts: Record<string, LikedPost>) {
  return {
    loadPost: async (postId: string): Promise<LikedPost | null> =>
      posts[postId] ?? null,
  };
}

// A deterministic fake embedding generator for the SEARCH path: the vector is a
// pure function of the query text, so re-running the same search yields the
// same embedding (no hidden global state, no cross-user coupling).
function makeSearchEmbedder() {
  return async (caption: string | null, _tags: string[]): Promise<number[] | null> => {
    const text = (caption ?? "").trim();
    if (!text) return null;
    // A tiny stable 3-dim embedding derived from the characters of the query.
    let a = 0;
    let b = 0;
    let c = 0;
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      if (i % 3 === 0) a += code;
      else if (i % 3 === 1) b += code;
      else c += code;
    }
    const n = text.length || 1;
    return [a / n, b / n, c / n];
  };
}

// ---------------------------------------------------------------------------
// Generators
// ---------------------------------------------------------------------------

// A distinct, labelled user id so no two generated users collide.
const userIdArb = fc
  .integer({ min: 0, max: 9999 })
  .map((n) => `user-${n}`);

const tagArb = fc.string({ minLength: 1, maxLength: 6 });

// An embedding, or null (the Req 5.4 fallback). Fixed dimension so averaging is
// well-defined across a user's own sequence.
const embeddingArb = fc.option(
  fc.array(fc.double({ min: -5, max: 5, noNaN: true }), {
    minLength: 3,
    maxLength: 3,
  }),
  { nil: null },
);

const interactionArb: fc.Arbitrary<TasteInteraction> = fc.record({
  tags: fc.array(tagArb, { maxLength: 4 }),
  embedding: embeddingArb,
});

// A "like" action, carrying the post's own embedding + tags.
const likeActionArb = fc.record({
  kind: fc.constant("like" as const),
  post: fc.record({
    tags: fc.array(tagArb, { maxLength: 4 }),
    embedding: embeddingArb,
  }),
});

// A "search" action, carrying the raw query text.
const searchActionArb = fc.record({
  kind: fc.constant("search" as const),
  query: fc.string({ minLength: 1, maxLength: 12 }),
});

const actionArb = fc.oneof(likeActionArb, searchActionArb);

type Action =
  | { kind: "like"; post: LikedPost }
  | { kind: "search"; query: string };

// Compute the public taste a user would reach by replaying their actions in
// order against a store, through the real orchestrators.
async function replayActions(
  userId: string,
  actions: Action[],
  store: ReturnType<typeof makeSharedTasteStore>,
): Promise<TasteState | null> {
  const embedder = makeSearchEmbedder();
  let last: TasteState | null = null;
  for (let i = 0; i < actions.length; i++) {
    const action = actions[i];
    if (action.kind === "like") {
      const postId = `${userId}::post::${i}`;
      const catalogue = makePostCatalogue({ [postId]: action.post });
      last = await recordLikeInteraction(userId, postId, {
        ...store,
        loadPost: catalogue.loadPost,
      });
    } else {
      last = await recordSearchInteraction(userId, action.query, {
        ...store,
        generateEmbedding: embedder,
      });
    }
  }
  return last;
}

// ---------------------------------------------------------------------------
// Property 2 — isolation: other users' interactions never move U's row.
// ---------------------------------------------------------------------------

describe("Property 2: taste from own interactions only (Req 5.2)", () => {
  // **Validates: Requirements 5.2**
  it("U's final taste is identical whether or not OTHER users act through the same store", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(actionArb, { minLength: 1, maxLength: 8 }),
        // Other users: each a distinct id with their own action sequence.
        fc.array(
          fc.record({
            id: fc.integer({ min: 1, max: 50 }).map((n) => `other-${n}`),
            actions: fc.array(actionArb, { maxLength: 6 }),
          }),
          { maxLength: 5 },
        ),
        // An interleaving seed: how U's actions are mixed with everyone else's.
        fc.array(fc.nat(), { maxLength: 40 }),
        async (uActions, others, interleaveSeed) => {
          const targetId = "target-user";

          // --- Run A: U alone, private store. The ground truth for U. ---
          const soloStore = makeSharedTasteStore();
          await replayActions(targetId, uActions, soloStore);
          const soloRow = soloStore.raw(targetId);

          // --- Run B: everyone shares ONE store; actions are interleaved. ---
          const sharedStore = makeSharedTasteStore();

          // Build per-user action queues. U's queue must stay in its own order.
          const queues: Array<{ id: string; actions: Action[] }> = [
            { id: targetId, actions: [...uActions] },
            ...others.map((o) => ({ id: o.id, actions: [...o.actions] })),
          ];
          const cursors = queues.map(() => 0);
          const embedder = makeSearchEmbedder();
          const postCounters = new Map<string, number>();

          const totalActions = queues.reduce((s, q) => s + q.actions.length, 0);
          let step = 0;
          while (step < totalActions) {
            // Pick the next queue that still has actions, driven by the seed so
            // the interleaving is arbitrary but U's relative order is preserved.
            const seed =
              interleaveSeed.length > 0
                ? interleaveSeed[step % interleaveSeed.length]
                : step;
            const liveQueues = queues
              .map((q, idx) => ({ idx, remaining: q.actions.length - cursors[idx] }))
              .filter((q) => q.remaining > 0);
            const chosen = liveQueues[seed % liveQueues.length];
            const qIdx = chosen.idx;
            const { id, actions } = queues[qIdx];
            const action = actions[cursors[qIdx]];
            cursors[qIdx] += 1;

            if (action.kind === "like") {
              const n = (postCounters.get(id) ?? 0) + 1;
              postCounters.set(id, n);
              const postId = `${id}::post::${n}`;
              const catalogue = makePostCatalogue({ [postId]: action.post });
              await recordLikeInteraction(id, postId, {
                ...sharedStore,
                loadPost: catalogue.loadPost,
              });
            } else {
              await recordSearchInteraction(id, action.query, {
                ...sharedStore,
                generateEmbedding: embedder,
              });
            }
            step += 1;
          }

          const sharedRow = sharedStore.raw(targetId);

          // U's persisted row is identical in both runs: other users' writes,
          // interleaved in any order through the same store, left it untouched.
          expect(sharedRow).toEqual(soloRow);
        },
      ),
      { numRuns: 200 },
    );
  });

  // **Validates: Requirements 5.2**
  it("replaying U's OWN actions is deterministic: same inputs, same row (pure function)", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(actionArb, { minLength: 1, maxLength: 8 }),
        async (uActions) => {
          const storeA = makeSharedTasteStore();
          const storeB = makeSharedTasteStore();
          await replayActions("u", uActions, storeA);
          await replayActions("u", uActions, storeB);
          // Same own-interaction sequence → identical taste. No hidden input.
          expect(storeB.raw("u")).toEqual(storeA.raw("u"));
        },
      ),
      { numRuns: 200 },
    );
  });

  // **Validates: Requirements 5.2**
  it("the orchestrators only ever touch the acting user's row (loads/saves are self-scoped)", async () => {
    await fc.assert(
      fc.asyncProperty(
        userIdArb,
        fc.array(actionArb, { minLength: 1, maxLength: 6 }),
        async (userId, actions) => {
          const store = makeSharedTasteStore();
          await replayActions(userId, actions, store);
          // Every load and save during U's own replay targeted U, nobody else.
          for (const id of store.loadCalls) expect(id).toBe(userId);
          for (const id of store.saveCalls) expect(id).toBe(userId);
        },
      ),
      { numRuns: 150 },
    );
  });

  // **Validates: Requirements 5.2**
  it("updateTaste depends only on (tags, embedding) — there is no paid-signal input", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(interactionArb, { minLength: 1, maxLength: 10 }),
        async (interactions) => {
          // Fold the same own-interaction sequence twice. The interaction type
          // carries ONLY tags + embedding (no advertiser/promoted/payment
          // field), so the outcome is a pure function of those inputs.
          let a: InternalTasteState = { ...emptyTaste(), vectorSampleCount: 0 };
          let b: InternalTasteState = { ...emptyTaste(), vectorSampleCount: 0 };
          for (const it of interactions) {
            a = updateTaste(a, it);
            // Rebuild an equivalent interaction from scratch to prove nothing
            // outside (tags, embedding) could have leaked in.
            b = updateTaste(b, {
              tags: [...it.tags],
              embedding: it.embedding === null ? null : [...it.embedding],
            });
          }
          expect(b).toEqual(a);
        },
      ),
      { numRuns: 300 },
    );
  });
});
