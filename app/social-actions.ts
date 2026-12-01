"use server";

// Server Actions for the light-social features (Task 6.1, Req 4.1/4.2/4.3).
//
// These run only on the server. Each one:
//   1. Requires a signed-in user (getCurrentUser) — otherwise it refuses.
//   2. Delegates the rules (toggle semantics, no self-follow, comment
//      validation) to the pure core in lib/social.ts, wiring in the real
//      Prisma reads/writes as that core's dependencies.
//   3. Calls revalidatePath("/") so the feed re-renders with the persisted
//      counts and the new comment.
//
// The forms in app/feed-post.tsx post to these via <form action={...}>, so the
// whole flow is progressive-enhancement friendly and needs no client-side fetch
// code.
//
// TASK-8 SEAM (now wired for likes): `toggleLike` fires `onTasteSignal` when a
// like is newly added, and we pass a callback that folds the liked post into
// the acting user's taste profile (Task 8.2, Req 5.2/5.3/5.4). It is
// best-effort — `emitTasteSignal` in lib/social.ts swallows and logs any throw,
// so a taste failure never fails the like. The FOLLOW path deliberately leaves
// `onTasteSignal` unset: per Req 5.2 the taste profile learns from likes and
// searches, not from follows.

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";
import {
  addComment,
  toggleFollow,
  toggleLike,
} from "@/lib/social";
import { generatePostEmbedding } from "@/lib/embedding";
import {
  recordLikeInteraction,
  recordSearchInteraction,
  type RecordLikeDeps,
  type TasteUpsert,
} from "@/lib/taste";

/**
 * Prisma-backed taste store, scoped per user (Req 5.2). Shared by the like path
 * here and the search path (Task 12.1). `loadTaste` returns the RAW row so the
 * taste engine can read its own bookkeeping key out of `tagWeights`; `saveTaste`
 * upserts on the unique `userId`.
 */
// NOTE: not exported. A "use server" module may only export async functions,
// and this is a synchronous factory used only within this file.
function prismaTasteStore(): Pick<
  RecordLikeDeps,
  "loadTaste" | "saveTaste"
> {
  return {
    loadTaste: async (userId) => {
      const row = await prisma.userTaste.findUnique({ where: { userId } });
      if (!row) return null;
      return {
        vector: row.vector,
        tagWeights: row.tagWeights,
        interactionCount: row.interactionCount,
      };
    },
    saveTaste: async (userId: string, data: TasteUpsert) => {
      await prisma.userTaste.upsert({
        where: { userId },
        update: {
          vector: data.vector,
          tagWeights: data.tagWeights,
          interactionCount: data.interactionCount,
        },
        create: {
          userId,
          vector: data.vector,
          tagWeights: data.tagWeights,
          interactionCount: data.interactionCount,
        },
      });
    },
  };
}

/**
 * Like or unlike a post (Req 4.1). Idempotent: the unique (userId, postId)
 * index means a double-submit can't create two likes. Requires sign-in.
 */
export async function toggleLikeAction(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  if (!user?.id) return; // Signed-out: no-op. The UI only shows this to signed-in users.

  const postId = String(formData.get("postId") ?? "");
  if (!postId) return;

  try {
    await toggleLike(user.id, postId, {
      hasLike: async (userId, pId) =>
        (await prisma.like.count({ where: { userId, postId: pId } })) > 0,
      addLike: async (userId, pId) => {
        // upsert keeps this idempotent even under a race / double click.
        await prisma.like.upsert({
          where: { userId_postId: { userId, postId: pId } },
          update: {},
          create: { userId, postId: pId },
        });
      },
      removeLike: async (userId, pId) => {
        await prisma.like.deleteMany({ where: { userId, postId: pId } });
      },
      countLikes: (pId) => prisma.like.count({ where: { postId: pId } }),
      // Task 8.2: fold the liked post into the user's taste. Fires only on a
      // newly-added like; best-effort (emitTasteSignal swallows any throw).
      onTasteSignal: async (signal) => {
        if (signal.kind !== "like") return;
        await recordLikeInteraction(signal.userId, signal.postId, {
          ...prismaTasteStore(),
          loadPost: async (pId) => {
            const post = await prisma.post.findUnique({
              where: { id: pId },
              select: { embedding: true, tags: true },
            });
            if (!post) return null;
            return { embedding: post.embedding, tags: post.tags };
          },
        });
      },
    });
  } catch (err) {
    // Don't crash the page if the DB is unreachable; the next render just shows
    // the unchanged state.
    console.error("toggleLikeAction failed:", err);
  }

  revalidatePath("/");
}

/**
 * Add a comment to a post (Req 4.2). Blank/oversized comments are rejected by
 * the core without a write. Requires sign-in.
 */
export async function addCommentAction(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  if (!user?.id) return;

  const postId = String(formData.get("postId") ?? "");
  const body = String(formData.get("body") ?? "");
  if (!postId) return;

  try {
    await addComment(user.id, postId, body, {
      saveComment: (userId, pId, text) =>
        prisma.comment.create({
          data: { userId, postId: pId, body: text },
          select: { id: true, createdAt: true },
        }),
    });
  } catch (err) {
    console.error("addCommentAction failed:", err);
  }

  revalidatePath("/");
}

/**
 * Follow or unfollow another user (Req 4.3). A user cannot follow themselves;
 * that is rejected by the core before any write. Requires sign-in.
 */
export async function toggleFollowAction(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  if (!user?.id) return;

  const targetUserId = String(formData.get("targetUserId") ?? "");
  if (!targetUserId) return;

  try {
    await toggleFollow(user.id, targetUserId, {
      hasFollow: async (followerId, followingId) =>
        (await prisma.follow.count({ where: { followerId, followingId } })) > 0,
      addFollow: async (followerId, followingId) => {
        await prisma.follow.upsert({
          where: {
            followerId_followingId: { followerId, followingId },
          },
          update: {},
          create: { followerId, followingId },
        });
      },
      removeFollow: async (followerId, followingId) => {
        await prisma.follow.deleteMany({
          where: { followerId, followingId },
        });
      },
      countFollowers: (followingId) =>
        prisma.follow.count({ where: { followingId } }),
      // onTasteSignal intentionally unset: per Req 5.2 taste learns from likes
      // and searches, not from follows.
    });
  } catch (err) {
    console.error("toggleFollowAction failed:", err);
  }

  revalidatePath("/");
}

/**
 * Fold a search query into the acting user's taste profile (Task 8.2, Req 5.2 /
 * 5.3 / 8.2). This is the REUSABLE taste-update entry point for search: Task
 * 12.1's search UI calls this after returning results, so the taste path exists
 * and is wired now even though no search screen exists yet.
 *
 * Best-effort by design — like the taste hook on likes, a taste failure here
 * must never fail the user's search. We swallow and log any error. The embedding
 * is generated from the query via lib/embedding.ts; when the API is unavailable
 * it returns null and only tag weights move (Req 5.4). Scoped to the signed-in
 * user only (Req 5.2).
 */
export async function recordSearchTaste(query: string): Promise<void> {
  const user = await getCurrentUser();
  if (!user?.id) return;

  try {
    await recordSearchInteraction(user.id, query, {
      ...prismaTasteStore(),
      generateEmbedding: (caption, tags) =>
        generatePostEmbedding(caption, tags),
    });
  } catch (err) {
    // Taste is additive; never fail the search because taste failed.
    console.error("recordSearchTaste failed (ignored):", err);
  }
}
