// Upload route handler (Req 2).
//
// This is the single server endpoint the upload form posts to. It:
//   1. Requires a signed-in user (getCurrentUser) — otherwise 401.
//   2. Reads the image, filter choice, caption, and tags from the multipart form.
//   3. Uploads the image to Cloudinary WITH the chosen retro filter baked in.
//   4. ONLY AFTER a successful upload, creates the Post row pointing at the
//      returned (filtered) URL, with caption and parsed tags.
//
// Order matters for Property 4 ("no partial posts", Req 2.4): the Cloudinary
// upload happens first. If it throws, we return an error to the user and create
// NO Post row. The database write is reached only on a successful upload, so a
// Post can never exist without its image.
//
// After a successful upload, the post's caption+tags are turned into a taste
// embedding (Task 8.1, Req 5.1) and stored on the Post row. That step is
// best-effort: if the embedding API isn't set up or fails, the post is still
// created with an empty embedding and Discovery falls back to tag weights
// (Req 5.4 / Property 5). See lib/embedding.ts.

import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { createPost } from "@/lib/createPost";
import { generatePostEmbedding } from "@/lib/embedding";
import {
  uploadImageWithFilter,
  isCloudinaryConfigured,
  isRetroFilterId,
  DEFAULT_FILTER_ID,
} from "@/lib/cloudinary";

// Cap uploads so a single request can't try to buffer an enormous file.
const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB

/**
 * Turn the free-text tags field into a clean, de-duplicated string array.
 * Accepts comma- OR whitespace-separated input, strips a leading "#", lowercases,
 * and drops blanks. Example: "#Sunset, beach  Golden" -> ["sunset","beach","golden"].
 */
function parseTags(raw: string): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const piece of raw.split(/[,\n]+|\s{2,}|\s+#/)) {
    const tag = piece.trim().replace(/^#+/, "").toLowerCase();
    if (tag && !seen.has(tag)) {
      seen.add(tag);
      tags.push(tag);
    }
  }
  return tags;
}

export async function POST(request: Request) {
  // 1. Authentication — only signed-in users may post.
  const user = await getCurrentUser();
  if (!user?.id) {
    return NextResponse.json(
      { error: "You must be signed in to post." },
      { status: 401 },
    );
  }

  // Fail early with a friendly message if the Cloudinary keys aren't set yet,
  // rather than surfacing a raw SDK error. No Post row is created.
  if (!isCloudinaryConfigured()) {
    return NextResponse.json(
      {
        error:
          "Image hosting isn't set up yet. Add your three Cloudinary keys to .env.local (see KEYS.md) and restart the app.",
      },
      { status: 503 },
    );
  }

  // 2. Parse the multipart form.
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Could not read the upload form. Please try again." },
      { status: 400 },
    );
  }

  const imageField = form.get("image");
  const filterRaw = form.get("filter");
  const captionRaw = form.get("caption");
  const tagsRaw = form.get("tags");

  if (!(imageField instanceof File) || imageField.size === 0) {
    return NextResponse.json(
      { error: "Please choose an image to upload." },
      { status: 400 },
    );
  }

  if (imageField.size > MAX_IMAGE_BYTES) {
    return NextResponse.json(
      { error: "That image is too large. Please choose one under 10 MB." },
      { status: 400 },
    );
  }

  const filterId = isRetroFilterId(filterRaw) ? filterRaw : DEFAULT_FILTER_ID;
  const caption =
    typeof captionRaw === "string" && captionRaw.trim().length > 0
      ? captionRaw.trim()
      : null;
  const tags = typeof tagsRaw === "string" ? parseTags(tagsRaw) : [];

  // Read the file into a Buffer for the Cloudinary upload stream.
  const bytes = Buffer.from(await imageField.arrayBuffer());

  // 3 + 4. Upload-then-persist. The core logic lives in lib/createPost.ts so it
  //         can be tested directly; here we wire in the real Cloudinary upload
  //         and the real Prisma write. The upload runs FIRST, and the Post row
  //         is written only on success — guaranteeing no partial Post
  //         (Property 4, Req 2.4).
  const result = await createPost(
    { authorId: user.id, bytes, filterId, caption, tags },
    {
      uploadImage: uploadImageWithFilter,
      // Taste fingerprint from caption+tags (Req 5.1). Best-effort: returns
      // null on any failure/misconfiguration, which createPost stores as [].
      generateEmbedding: generatePostEmbedding,
      persistPost: ({
        authorId,
        imageUrl,
        caption: cap,
        tags: postTags,
        embedding,
      }) =>
        prisma.post.create({
          data: {
            authorId,
            imageUrl,
            caption: cap,
            tags: postTags,
            embedding,
          },
          select: { id: true },
        }),
    },
  );

  switch (result.kind) {
    case "created":
      return NextResponse.json(
        { ok: true, postId: result.postId },
        { status: 201 },
      );

    case "upload_failed":
      // The upload threw, so we never touched the database — no partial Post.
      console.error("Cloudinary upload failed:", result.error);
      return NextResponse.json(
        {
          error:
            "Sorry, the image upload failed and nothing was saved. Please try again.",
        },
        { status: 502 },
      );

    case "persist_failed":
      // The image is in Cloudinary but the DB write failed. There is still no
      // Post row, so the "no partial post" guarantee holds. We report failure;
      // the orphaned Cloudinary asset is harmless and can be cleaned up later.
      console.error("Post creation failed after upload:", result.error);
      return NextResponse.json(
        {
          error:
            "Your photo uploaded but saving the post failed, so nothing was posted. Please try again.",
        },
        { status: 500 },
      );
  }
}
