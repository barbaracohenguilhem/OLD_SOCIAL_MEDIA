// Prototype-key safety for the tag-weight map (Task 9.1 accompanying fix).
//
// `bumpTagWeights` once read `next[clean] ?? 0` off a plain object. For a tag
// literally named after an Object.prototype member — "constructor", "toString",
// "hasOwnProperty", "valueOf" — that read returned an inherited FUNCTION, so
// `fn + 1` produced NaN; and "__proto__" assignment on a plain object mutates
// the prototype instead of storing a data key (prototype pollution). This file
// pins the fix: those names count exactly like any ordinary tag, no NaN, no
// pollution, and the weights survive a save/load round-trip through the raw
// JSON (the Prisma Json column), including alongside the reserved
// VECTOR_SAMPLE_COUNT_KEY bookkeeping.
//
// Everything is in-memory: no database, no network.

import { describe, it, expect } from "vitest";

import {
  emptyTaste,
  updateTaste,
  recordLikeInteraction,
  publicTasteFromStored,
  VECTOR_SAMPLE_COUNT_KEY,
  type InternalTasteState,
  type LikedPost,
  type RecordLikeDeps,
  type StoredTaste,
  type TasteUpsert,
} from "@/lib/taste";

const PROTO_TAGS = [
  "constructor",
  "toString",
  "hasOwnProperty",
  "valueOf",
  "__proto__",
];

function freshState(): InternalTasteState {
  return { ...emptyTaste(), vectorSampleCount: 0 };
}

/** An in-memory UserTaste store modelling the Prisma upsert + raw-JSON column. */
function makeTasteStore() {
  let row: StoredTaste | null = null;
  return {
    loadTaste: async (_userId: string) => row,
    saveTaste: async (_userId: string, data: TasteUpsert) => {
      // Round-trip through JSON exactly like the Prisma Json column would, so
      // we also prove the weights SERIALIZE cleanly (no prototype surprises).
      row = {
        vector: data.vector,
        tagWeights: JSON.parse(JSON.stringify(data.tagWeights)),
        interactionCount: data.interactionCount,
      };
    },
    get raw() {
      return row;
    },
  };
}

function makeLikeDeps(
  store: ReturnType<typeof makeTasteStore>,
  posts: Record<string, LikedPost>,
): RecordLikeDeps {
  return {
    loadTaste: store.loadTaste,
    saveTaste: store.saveTaste,
    loadPost: async (postId: string) => posts[postId] ?? null,
  };
}

describe("tag-weight prototype-key safety (accompanying fix)", () => {
  it("updateTaste counts Object.prototype-named tags correctly (no NaN)", () => {
    let state = freshState();
    // Fold the reserved names twice so a correct count is exactly 2.
    state = updateTaste(state, { tags: PROTO_TAGS, embedding: null });
    state = updateTaste(state, { tags: PROTO_TAGS, embedding: null });

    for (const tag of PROTO_TAGS) {
      expect(state.tagWeights[tag]).toBe(2);
      expect(Number.isNaN(state.tagWeights[tag])).toBe(false);
    }
    // A normal tag mixed in still behaves identically.
    const withNormal = updateTaste(state, { tags: ["sunset"], embedding: null });
    expect(withNormal.tagWeights["sunset"]).toBe(1);
    expect(withNormal.tagWeights["constructor"]).toBe(2);
  });

  it("does not pollute Object.prototype via a '__proto__' tag", () => {
    let state = freshState();
    state = updateTaste(state, { tags: ["__proto__"], embedding: null });
    expect(state.tagWeights["__proto__"]).toBe(1);
    // The global prototype must be untouched: no stray numeric property leaked.
    expect(({} as Record<string, unknown>)["__proto__"]).not.toBe(1);
    expect(Object.prototype).not.toHaveProperty("1");
  });

  it("round-trips proto-named weights through save/load + the bookkeeping key", async () => {
    const store = makeTasteStore();
    const post: LikedPost = {
      embedding: [1, 2, 3],
      tags: [...PROTO_TAGS, "sunset"],
    };
    const deps = makeLikeDeps(store, { "post-1": post, "post-2": post });

    await recordLikeInteraction("user-1", "post-1", deps);
    await recordLikeInteraction("user-1", "post-2", deps);

    // The raw persisted JSON carries the reserved key AND the proto-named tags.
    const raw = store.raw;
    expect(raw).not.toBeNull();
    if (!raw) return;
    const rawWeights = raw.tagWeights as Record<string, number>;
    expect(rawWeights[VECTOR_SAMPLE_COUNT_KEY]).toBe(2); // two embedded likes

    // Decoding to the PUBLIC taste strips the bookkeeping key but keeps every
    // proto-named tag with its correct count, free of NaN.
    const publicTaste = publicTasteFromStored(raw);
    expect(publicTaste.tagWeights).not.toHaveProperty(VECTOR_SAMPLE_COUNT_KEY);
    for (const tag of PROTO_TAGS) {
      expect(publicTaste.tagWeights[tag]).toBe(2);
      expect(Number.isNaN(publicTaste.tagWeights[tag])).toBe(false);
    }
    expect(publicTaste.tagWeights["sunset"]).toBe(2);
    // The vector was still averaged normally (two identical embeddings).
    expect(publicTaste.vector).toEqual([1, 2, 3]);
  });
});
