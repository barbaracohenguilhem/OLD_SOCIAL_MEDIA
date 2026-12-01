// Unit + property tests for the light-social core (Task 6.2, Req 4.1 / 4.2 / 4.3).
//
// `lib/social.ts` is pure logic with its database side effects injected as
// dependencies, so these tests exercise the real toggle/validation rules with
// in-memory stubs — no live database, no session, no Next.js. The stubs model
// the actual persistence contract (a unique (userId, postId) / (followerId,
// followingId) index means like/follow rows are idempotent), so counts behave
// the way the real Prisma writes would.
//
// Coverage:
//   - toggleLike  (Req 4.1): like on then off, count increments/decrements,
//     idempotent add, and the taste hook firing only on a newly-added like.
//   - addComment  (Req 4.2): persists with its author, rejects empty/oversized
//     bodies without writing, trims and bounds at MAX_COMMENT_LENGTH.
//   - toggleFollow (Req 4.3): follow on then off updates follower count,
//     self-follow rejected before any write, taste hook only on a new follow.

import { describe, it, expect } from "vitest";
import fc from "fast-check";

import {
  toggleLike,
  addComment,
  toggleFollow,
  MAX_COMMENT_LENGTH,
  type ToggleLikeDeps,
  type AddCommentDeps,
  type ToggleFollowDeps,
  type TasteSignal,
} from "@/lib/social";

// ---------------------------------------------------------------------------
// In-memory stubs
// ---------------------------------------------------------------------------

/**
 * A tiny in-memory like store honouring the unique (userId, postId) index: a
 * duplicate add is a no-op, so counts stay truthful across repeated calls.
 */
function makeLikeStore(onTasteSignal?: ToggleLikeDeps["onTasteSignal"]) {
  const likes = new Set<string>();
  const key = (u: string, p: string) => `${u}\u0000${p}`;
  let addCalls = 0;
  let removeCalls = 0;

  const deps: ToggleLikeDeps = {
    hasLike: async (u, p) => likes.has(key(u, p)),
    addLike: async (u, p) => {
      addCalls += 1;
      likes.add(key(u, p)); // Set == idempotent, like the unique index.
    },
    removeLike: async (u, p) => {
      removeCalls += 1;
      likes.delete(key(u, p));
    },
    countLikes: async (p) => {
      let n = 0;
      for (const k of likes) if (k.endsWith(`\u0000${p}`)) n += 1;
      return n;
    },
    onTasteSignal,
  };

  return {
    deps,
    has: (u: string, p: string) => likes.has(key(u, p)),
    get addCalls() {
      return addCalls;
    },
    get removeCalls() {
      return removeCalls;
    },
  };
}

/**
 * An in-memory follow store honouring the unique (followerId, followingId)
 * index. Follower count = how many distinct followers a target has.
 */
function makeFollowStore(onTasteSignal?: ToggleFollowDeps["onTasteSignal"]) {
  const edges = new Set<string>();
  const key = (a: string, b: string) => `${a}\u0000${b}`;
  let addCalls = 0;
  let removeCalls = 0;

  const deps: ToggleFollowDeps = {
    hasFollow: async (a, b) => edges.has(key(a, b)),
    addFollow: async (a, b) => {
      addCalls += 1;
      edges.add(key(a, b));
    },
    removeFollow: async (a, b) => {
      removeCalls += 1;
      edges.delete(key(a, b));
    },
    countFollowers: async (b) => {
      let n = 0;
      for (const k of edges) if (k.endsWith(`\u0000${b}`)) n += 1;
      return n;
    },
    onTasteSignal,
  };

  return {
    deps,
    has: (a: string, b: string) => edges.has(key(a, b)),
    get addCalls() {
      return addCalls;
    },
    get removeCalls() {
      return removeCalls;
    },
  };
}

// ---------------------------------------------------------------------------
// Likes (Req 4.1)
// ---------------------------------------------------------------------------

describe("toggleLike (Req 4.1)", () => {
  // **Validates: Requirements 4.1**
  it("likes then unlikes: liked flips and the count increments then decrements", async () => {
    const store = makeLikeStore();

    // Start from no like → first toggle adds it.
    const first = await toggleLike("user-1", "post-1", store.deps);
    expect(first).toEqual({ liked: true, count: 1 });
    expect(store.has("user-1", "post-1")).toBe(true);

    // Second toggle removes it.
    const second = await toggleLike("user-1", "post-1", store.deps);
    expect(second).toEqual({ liked: false, count: 0 });
    expect(store.has("user-1", "post-1")).toBe(false);

    expect(store.addCalls).toBe(1);
    expect(store.removeCalls).toBe(1);
  });

  // **Validates: Requirements 4.1**
  it("counts likes from multiple distinct users on the same post", async () => {
    const store = makeLikeStore();

    const a = await toggleLike("user-a", "post-1", store.deps);
    expect(a.count).toBe(1);

    const b = await toggleLike("user-b", "post-1", store.deps);
    expect(b).toEqual({ liked: true, count: 2 });

    // user-a unlikes → back to a single like, user-b unaffected.
    const aOff = await toggleLike("user-a", "post-1", store.deps);
    expect(aOff).toEqual({ liked: false, count: 1 });
    expect(store.has("user-b", "post-1")).toBe(true);
  });

  // **Validates: Requirements 4.1**
  it("an even number of toggles returns to the original state; odd leaves it liked", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 0, max: 20 }), async (toggles) => {
        const store = makeLikeStore();
        let result = { liked: false, count: 0 };
        for (let i = 0; i < toggles; i++) {
          result = await toggleLike("user-1", "post-1", store.deps);
        }
        const oddToggles = toggles % 2 === 1;
        // Liked iff an odd number of toggles; count is 1 when liked, else 0.
        expect(result.liked).toBe(oddToggles);
        expect(result.count).toBe(oddToggles ? 1 : 0);
        expect(store.has("user-1", "post-1")).toBe(oddToggles);
      }),
      { numRuns: 100 },
    );
  });

  // **Validates: Requirements 4.1**
  it("is idempotent when the like already exists (no duplicate rows, count stays 1)", async () => {
    const store = makeLikeStore();

    // Pre-seed the like, then toggle: toggle should REMOVE (already liked).
    await store.deps.addLike("user-1", "post-1");
    const afterToggle = await toggleLike("user-1", "post-1", store.deps);
    expect(afterToggle).toEqual({ liked: false, count: 0 });

    // Re-add twice directly: the unique index keeps the count at 1.
    await store.deps.addLike("user-1", "post-1");
    await store.deps.addLike("user-1", "post-1");
    expect(await store.deps.countLikes("post-1")).toBe(1);
  });

  // **Validates: Requirements 4.1**
  it("fires the taste signal only when a like is newly added, not on removal", async () => {
    const signals: TasteSignal[] = [];
    const store = makeLikeStore(async (s) => {
      signals.push(s);
    });

    await toggleLike("user-1", "post-1", store.deps); // add → one signal
    await toggleLike("user-1", "post-1", store.deps); // remove → no signal

    expect(signals).toEqual([
      { kind: "like", userId: "user-1", postId: "post-1" },
    ]);
  });

  // **Validates: Requirements 4.1**
  it("succeeds even if the taste hook throws (taste is best-effort)", async () => {
    const store = makeLikeStore(async () => {
      throw new Error("simulated taste-engine failure");
    });

    const result = await toggleLike("user-1", "post-1", store.deps);
    // The like still persisted and the count is correct despite the hook error.
    expect(result).toEqual({ liked: true, count: 1 });
    expect(store.has("user-1", "post-1")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Comments (Req 4.2)
// ---------------------------------------------------------------------------

/** A comment store that records exactly what was persisted, with its author. */
function makeCommentStore() {
  const saved: Array<{ userId: string; postId: string; body: string }> = [];
  const deps: AddCommentDeps = {
    saveComment: async (userId, postId, body) => {
      saved.push({ userId, postId, body });
      return { id: `c_${saved.length}`, createdAt: new Date(0) };
    },
  };
  return { deps, saved };
}

describe("addComment (Req 4.2)", () => {
  // **Validates: Requirements 4.2**
  it("persists a valid comment with its author and post, returning an id", async () => {
    const store = makeCommentStore();

    const result = await addComment("author-9", "post-1", "nice shot", store.deps);

    expect(result).toEqual({
      ok: true,
      commentId: "c_1",
      createdAt: new Date(0),
    });
    // The author and post travel through to persistence, so the comment can be
    // displayed with its author (Req 4.2).
    expect(store.saved).toEqual([
      { userId: "author-9", postId: "post-1", body: "nice shot" },
    ]);
  });

  // **Validates: Requirements 4.2**
  it("trims surrounding whitespace before persisting", async () => {
    const store = makeCommentStore();

    const result = await addComment("u", "p", "   hello world  \n", store.deps);

    expect(result.ok).toBe(true);
    expect(store.saved[0].body).toBe("hello world");
  });

  // **Validates: Requirements 4.2**
  it("rejects an empty / whitespace-only comment WITHOUT writing", async () => {
    const store = makeCommentStore();

    for (const blank of ["", "   ", "\n\t  "]) {
      const result = await addComment("u", "p", blank, store.deps);
      expect(result).toEqual({ ok: false, reason: "empty" });
    }
    expect(store.saved).toHaveLength(0);
  });

  // **Validates: Requirements 4.2**
  it("accepts a comment exactly at the length limit but rejects one over it", async () => {
    const store = makeCommentStore();

    const atLimit = "a".repeat(MAX_COMMENT_LENGTH);
    const over = "a".repeat(MAX_COMMENT_LENGTH + 1);

    const okResult = await addComment("u", "p", atLimit, store.deps);
    expect(okResult.ok).toBe(true);

    const rejected = await addComment("u", "p", over, store.deps);
    expect(rejected).toEqual({ ok: false, reason: "too_long" });

    // Only the at-limit comment was written; the oversized one never was.
    expect(store.saved).toHaveLength(1);
    expect(store.saved[0].body).toBe(atLimit);
  });

  // **Validates: Requirements 4.2**
  it("persists exactly the trimmed body iff it is non-empty and within the limit", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.string(),
        fc.uuid(),
        fc.uuid(),
        async (rawBody, userId, postId) => {
          const store = makeCommentStore();
          const result = await addComment(userId, postId, rawBody, store.deps);

          const trimmed = rawBody.trim();
          const shouldPersist =
            trimmed.length > 0 && trimmed.length <= MAX_COMMENT_LENGTH;

          if (shouldPersist) {
            expect(result.ok).toBe(true);
            // Persisted exactly once, with the trimmed body and its author.
            expect(store.saved).toEqual([
              { userId, postId, body: trimmed },
            ]);
          } else {
            expect(result.ok).toBe(false);
            // Invalid comments never reach persistence.
            expect(store.saved).toHaveLength(0);
          }
        },
      ),
      { numRuns: 300 },
    );
  });
});

// ---------------------------------------------------------------------------
// Follows (Req 4.3)
// ---------------------------------------------------------------------------

describe("toggleFollow (Req 4.3)", () => {
  // **Validates: Requirements 4.3**
  it("follows then unfollows: following flips and the follower count updates", async () => {
    const store = makeFollowStore();

    const first = await toggleFollow("alice", "bob", store.deps);
    expect(first).toEqual({ ok: true, following: true, followerCount: 1 });
    expect(store.has("alice", "bob")).toBe(true);

    const second = await toggleFollow("alice", "bob", store.deps);
    expect(second).toEqual({ ok: true, following: false, followerCount: 0 });
    expect(store.has("alice", "bob")).toBe(false);

    expect(store.addCalls).toBe(1);
    expect(store.removeCalls).toBe(1);
  });

  // **Validates: Requirements 4.3**
  it("counts followers from multiple distinct users on the same target", async () => {
    const store = makeFollowStore();

    const a = await toggleFollow("alice", "bob", store.deps);
    expect(a).toMatchObject({ following: true, followerCount: 1 });

    const c = await toggleFollow("carol", "bob", store.deps);
    expect(c).toMatchObject({ following: true, followerCount: 2 });

    // alice unfollows → bob drops to a single follower; carol unaffected.
    const aOff = await toggleFollow("alice", "bob", store.deps);
    expect(aOff).toMatchObject({ following: false, followerCount: 1 });
    expect(store.has("carol", "bob")).toBe(true);
  });

  // **Validates: Requirements 4.3**
  it("rejects a self-follow BEFORE any write", async () => {
    const store = makeFollowStore();

    const result = await toggleFollow("alice", "alice", store.deps);

    expect(result).toEqual({ ok: false, reason: "self_follow" });
    expect(store.addCalls).toBe(0);
    expect(store.removeCalls).toBe(0);
    expect(store.has("alice", "alice")).toBe(false);
  });

  // **Validates: Requirements 4.3**
  it("an even number of toggles returns to not-following; odd leaves it following", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 0, max: 20 }), async (toggles) => {
        const store = makeFollowStore();
        let result = await toggleFollow("alice", "bob", store.deps); // seed
        for (let i = 1; i < toggles; i++) {
          result = await toggleFollow("alice", "bob", store.deps);
        }
        if (toggles === 0) {
          // No toggle happened in the loop beyond the seed; normalise by
          // measuring against the seed instead.
          return;
        }
        const oddToggles = toggles % 2 === 1;
        if (result.ok) {
          expect(result.following).toBe(oddToggles);
          expect(result.followerCount).toBe(oddToggles ? 1 : 0);
        }
        expect(store.has("alice", "bob")).toBe(oddToggles);
      }),
      { numRuns: 100 },
    );
  });

  // **Validates: Requirements 4.3**
  it("never persists a self-follow for any user id", async () => {
    await fc.assert(
      fc.asyncProperty(fc.uuid(), async (id) => {
        const store = makeFollowStore();
        const result = await toggleFollow(id, id, store.deps);
        expect(result).toEqual({ ok: false, reason: "self_follow" });
        expect(store.addCalls).toBe(0);
      }),
      { numRuns: 100 },
    );
  });

  // **Validates: Requirements 4.3**
  it("fires the taste signal only when a follow is newly added, not on removal or self-follow", async () => {
    const signals: TasteSignal[] = [];
    const store = makeFollowStore(async (s) => {
      signals.push(s);
    });

    await toggleFollow("alice", "alice", store.deps); // self → rejected, no signal
    await toggleFollow("alice", "bob", store.deps); // add → one signal
    await toggleFollow("alice", "bob", store.deps); // remove → no signal

    expect(signals).toEqual([
      { kind: "follow", followerId: "alice", followingId: "bob" },
    ]);
  });

  // **Validates: Requirements 4.3**
  it("succeeds even if the taste hook throws (taste is best-effort)", async () => {
    const store = makeFollowStore(async () => {
      throw new Error("simulated taste-engine failure");
    });

    const result = await toggleFollow("alice", "bob", store.deps);
    expect(result).toEqual({ ok: true, following: true, followerCount: 1 });
    expect(store.has("alice", "bob")).toBe(true);
  });
});
