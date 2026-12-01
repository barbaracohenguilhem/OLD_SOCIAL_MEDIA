// Core "upload-then-persist" logic for creating a post (Req 2, Property 4).
//
// This is the heart of the upload flow, extracted from app/api/upload/route.ts
// so it can be exercised directly in tests without a live Cloudinary account, a
// real database, or the Next.js request machinery.
//
// The ordering guarantee that matters for Property 4 ("no partial posts",
// Req 2.4) lives here: the image is uploaded FIRST, and the Post row is created
// ONLY AFTER a successful upload. If the upload throws, we return a failure and
// never touch persistence, so a Post can never exist without its image.
//
// Dependencies (the Cloudinary upload and the Post persistence) are passed in
// rather than imported, so the route wires in the real ones and tests can wire
// in stubs. The behavior is identical to the inline version it replaces.

/** What we need to create a post, once auth and form parsing are done. */
export interface CreatePostInput {
  authorId: string;
  bytes: Buffer;
  filterId: string;
  caption: string | null;
  tags: string[];
}

/** Uploads image bytes with a filter and resolves to the stored image URL. */
export type UploadImage = (bytes: Buffer, filterId: string) => Promise<string>;

/** Persists a post row and resolves to its new id. */
export type PersistPost = (data: {
  authorId: string;
  imageUrl: string;
  caption: string | null;
  tags: string[];
  /** The taste fingerprint; `[]` when no embedding could be generated. */
  embedding: number[];
}) => Promise<{ id: string }>;

/**
 * Generate the taste embedding for a post from its caption + tags (Task 8.1,
 * Req 5.1). It is best-effort: it resolves to a vector, or to `null` when one
 * cannot be produced (service down/unconfigured/timeout). It MUST NOT throw —
 * post creation treats a missing embedding as a normal, non-fatal outcome and
 * stores `[]`, so the user's post always succeeds (Req 5.4 / Property 5).
 */
export type GenerateEmbedding = (
  caption: string | null,
  tags: string[],
) => Promise<number[] | null>;

/** The dependencies the core logic needs; injected so they can be stubbed. */
export interface CreatePostDeps {
  uploadImage: UploadImage;
  persistPost: PersistPost;
  /**
   * Optional embedding generator (Task 8.1). When omitted, the post is created
   * with an empty embedding — exactly the Req 5.4 fallback — so older callers
   * and tests keep working unchanged.
   */
  generateEmbedding?: GenerateEmbedding;
}

/**
 * The possible outcomes, as plain data the route can map to HTTP responses.
 *
 *   - "created"       : upload succeeded AND the Post row was written.
 *   - "upload_failed" : the Cloudinary upload threw; NO Post row exists.
 *   - "persist_failed": the image uploaded but the DB write threw; still NO
 *                       Post row (the orphaned asset is harmless).
 */
export type CreatePostResult =
  | { kind: "created"; postId: string; imageUrl: string }
  | { kind: "upload_failed"; error: unknown }
  | { kind: "persist_failed"; error: unknown; imageUrl: string };

/**
 * Upload the image, then (only on success) persist the Post.
 *
 * Property 4 invariant: `persistPost` is called if and only if `uploadImage`
 * resolved. A rejected upload returns "upload_failed" before persistence is
 * ever reached, so no partial Post is created.
 *
 * Between a successful upload and persistence we generate the taste embedding
 * (Task 8.1, Req 5.1). This step is best-effort and sits OUTSIDE Property 4:
 * whether the embedding succeeds, fails, or is skipped, the Post is still
 * written. A missing embedding becomes `[]` on the row, which Discovery reads
 * as "fall back to tag weights" (Req 5.4 / Property 5). The embedding is never
 * allowed to fail the post, so even a throwing `generateEmbedding` is caught.
 */
export async function createPost(
  input: CreatePostInput,
  deps: CreatePostDeps,
): Promise<CreatePostResult> {
  // 1. Upload FIRST. A throw here means we never reach persistence.
  let imageUrl: string;
  try {
    imageUrl = await deps.uploadImage(input.bytes, input.filterId);
  } catch (error) {
    return { kind: "upload_failed", error };
  }

  // 1b. Best-effort embedding. Never fails the post: a missing/failed embedding
  //     stores `[]` and Discovery falls back to tag weights (Req 5.4). We guard
  //     even against a throwing generator so the embedding can't break posting.
  let embedding: number[] = [];
  if (deps.generateEmbedding) {
    try {
      const vector = await deps.generateEmbedding(input.caption, input.tags);
      if (vector && vector.length > 0) {
        embedding = vector;
      }
    } catch (error) {
      // Should not happen (the generator is meant to return null), but we never
      // let the user's post fail because the embedding service misbehaved.
      console.error(
        "Embedding generation threw during post creation (ignored):",
        error,
      );
    }
  }

  // 2. Only with a confirmed image URL do we write the Post row.
  try {
    const post = await deps.persistPost({
      authorId: input.authorId,
      imageUrl,
      caption: input.caption,
      tags: input.tags,
      embedding,
    });
    return { kind: "created", postId: post.id, imageUrl };
  } catch (error) {
    return { kind: "persist_failed", error, imageUrl };
  }
}
