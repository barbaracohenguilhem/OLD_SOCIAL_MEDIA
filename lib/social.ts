// Core logic for the light-social actions (Task 6.1, Req 4.1 / 4.2 / 4.3).
//
// Like `lib/createPost.ts`, the behaviour that matters is extracted here as
// pure functions with their side effects (database reads/writes) injected as
// dependencies. That keeps the rules — toggle semantics, "you can't follow
// yourself", what a comment needs — testable without a live database, the
// Next.js request machinery, or a session. The Server Actions in
// `app/social-actions.ts` wire in the real Prisma calls; tests wire in stubs.
//
// ---------------------------------------------------------------------------
// TASK-8 TASTE HOOK — EXTENSION POINT
// ---------------------------------------------------------------------------
// The design says: "Like and follow updates also trigger taste updates (Req 5)."
// The taste engine itself is Task 8 and is NOT built yet. So `toggleLike` and
// `toggleFollow` accept an OPTIONAL `onTasteSignal` callback. When Task 8 lands,
// it supplies that callback (updating the UserTaste vector / tag weights) and
// nothing else in this file or its callers has to change. When the callback is
// absent (today), the social action still fully succeeds — taste is purely
// additive, never a precondition for the like/follow itself.
//
// A taste signal is emitted ONLY when an interaction is newly ADDED (a like
// created, a follow created), never when it is removed, because taste is built
// from things a user expressed interest in. The signal is best-effort: see
// `emitTasteSignal` below — a failure in the (future) taste update must never
// fail the user's like/follow.

// ---------------------------------------------------------------------------
// Taste signal (the Task-8 seam)
// ---------------------------------------------------------------------------

/** The kinds of interaction that will feed the taste profile in Task 8. */
export type TasteSignal =
  | { kind: "like"; userId: string; postId: string }
  | { kind: "follow"; followerId: string; followingId: string };

/**
 * Called when a new positive interaction happens. Task 8 implements this to
 * update the user's taste vector / tag weights. It is optional and best-effort:
 * if omitted, or if it throws, the social action still succeeds.
 */
export type OnTasteSignal = (signal: TasteSignal) => Promise<void> | void;

/**
 * Run a taste-signal callback without ever letting it break the caller. A
 * rejected or throwing taste update is swallowed (and logged) so the like/follow
 * that triggered it is unaffected — this is the Property-5-style resilience the
 * design asks for, applied to the social path.
 */
async function emitTasteSignal(
  onTasteSignal: OnTasteSignal | undefined,
  signal: TasteSignal,
): Promise<void> {
  if (!onTasteSignal) return;
  try {
    await onTasteSignal(signal);
  } catch (err) {
    // Never fail the social action because the (future) taste update failed.
    console.error("Taste signal failed (ignored):", err);
  }
}

// ---------------------------------------------------------------------------
// Likes (Req 4.1)
// ---------------------------------------------------------------------------

export interface ToggleLikeDeps {
  /** True if this user already likes this post. */
  hasLike: (userId: string, postId: string) => Promise<boolean>;
  /** Create the like row (idempotent via the unique (userId, postId) index). */
  addLike: (userId: string, postId: string) => Promise<void>;
  /** Remove the like row. */
  removeLike: (userId: string, postId: string) => Promise<void>;
  /** Current number of likes on the post. */
  countLikes: (postId: string) => Promise<number>;
  /** Optional Task-8 taste hook; fired only when a like is newly added. */
  onTasteSignal?: OnTasteSignal;
}

export interface ToggleLikeResult {
  /** Whether the current user likes the post AFTER the toggle. */
  liked: boolean;
  /** The persisted like count AFTER the toggle. */
  count: number;
}

/**
 * Toggle the current user's like on a post and return the new state + count.
 *
 * If the user already likes the post, the like is removed; otherwise it is
 * added. The persisted count is read back after the write so the UI shows the
 * real stored number (Req 4.1), not an optimistic guess.
 */
export async function toggleLike(
  userId: string,
  postId: string,
  deps: ToggleLikeDeps,
): Promise<ToggleLikeResult> {
  const already = await deps.hasLike(userId, postId);

  if (already) {
    await deps.removeLike(userId, postId);
  } else {
    await deps.addLike(userId, postId);
    // Newly expressed interest → feed the (future) taste profile.
    await emitTasteSignal(deps.onTasteSignal, { kind: "like", userId, postId });
  }

  const count = await deps.countLikes(postId);
  return { liked: !already, count };
}

// ---------------------------------------------------------------------------
// Comments (Req 4.2)
// ---------------------------------------------------------------------------

export interface AddCommentDeps {
  /** Persist the comment and return its id + createdAt. */
  saveComment: (
    userId: string,
    postId: string,
    body: string,
  ) => Promise<{ id: string; createdAt: Date }>;
}

export type AddCommentResult =
  | { ok: true; commentId: string; createdAt: Date }
  | { ok: false; reason: "empty" | "too_long" };

/** Comments are trimmed and bounded so blanks and runaway text are rejected. */
export const MAX_COMMENT_LENGTH = 1000;

/**
 * Validate and persist a comment. A comment must be non-empty after trimming
 * and within the length limit; otherwise it is rejected WITHOUT a write (so no
 * blank comments are stored). On success the comment is persisted and can be
 * displayed with its author (Req 4.2).
 */
export async function addComment(
  userId: string,
  postId: string,
  rawBody: string,
  deps: AddCommentDeps,
): Promise<AddCommentResult> {
  const body = rawBody.trim();
  if (body.length === 0) return { ok: false, reason: "empty" };
  if (body.length > MAX_COMMENT_LENGTH) return { ok: false, reason: "too_long" };

  const saved = await deps.saveComment(userId, postId, body);
  return { ok: true, commentId: saved.id, createdAt: saved.createdAt };
}

// ---------------------------------------------------------------------------
// Follows (Req 4.3)
// ---------------------------------------------------------------------------

export interface ToggleFollowDeps {
  /** True if `followerId` already follows `followingId`. */
  hasFollow: (followerId: string, followingId: string) => Promise<boolean>;
  /** Create the follow edge (idempotent via the unique index). */
  addFollow: (followerId: string, followingId: string) => Promise<void>;
  /** Remove the follow edge. */
  removeFollow: (followerId: string, followingId: string) => Promise<void>;
  /** Current number of followers the `followingId` user has. */
  countFollowers: (followingId: string) => Promise<number>;
  /** Optional Task-8 taste hook; fired only when a follow is newly added. */
  onTasteSignal?: OnTasteSignal;
}

export type ToggleFollowResult =
  | {
      ok: true;
      /** Whether the current user follows the target AFTER the toggle. */
      following: boolean;
      /** The target's persisted follower count AFTER the toggle. */
      followerCount: number;
    }
  | { ok: false; reason: "self_follow" };

/**
 * Toggle `followerId`'s follow of `followingId` and return the new state +
 * follower count. A user cannot follow themselves — that is rejected before any
 * write. The follower count is read back after the write so the UI reflects the
 * persisted number (Req 4.3).
 */
export async function toggleFollow(
  followerId: string,
  followingId: string,
  deps: ToggleFollowDeps,
): Promise<ToggleFollowResult> {
  if (followerId === followingId) {
    return { ok: false, reason: "self_follow" };
  }

  const already = await deps.hasFollow(followerId, followingId);

  if (already) {
    await deps.removeFollow(followerId, followingId);
  } else {
    await deps.addFollow(followerId, followingId);
    // Newly expressed interest in this author → feed the (future) taste profile.
    await emitTasteSignal(deps.onTasteSignal, {
      kind: "follow",
      followerId,
      followingId,
    });
  }

  const followerCount = await deps.countFollowers(followingId);
  return { ok: true, following: !already, followerCount };
}
