// Property test for Property 4: "No partial posts" (Req 2.4).
//
// Design Property 4: "A Post row exists only if its image upload to Cloudinary
// succeeded. A failed upload leaves no post record."
//
// Requirement 2.4: "IF the upload fails THEN the system SHALL inform the user
// and SHALL NOT create a partial post record."
//
// We test the extracted upload-then-persist core (lib/createPost.ts) with the
// Cloudinary upload and the Post persistence replaced by stubs. Across many
// random inputs (captions, tags, filters) we randomly make the upload SUCCEED
// or THROW, and assert the invariant:
//
//     a Post is persisted  if and only if  the upload succeeded.
//
// Concretely: persistPost is called exactly when the upload resolved, is never
// called when the upload threw, and the persisted row carries the URL the
// upload returned. This runs with no live Cloudinary account and no database.

import { describe, it, expect } from "vitest";
import fc from "fast-check";

import { createPost } from "@/lib/createPost";

// A generator for a plausible upload input: an author id, some image bytes, a
// filter id (from the real catalogue plus some junk), a caption or null, and a
// de-duplicated-ish tag list. The exact shape doesn't affect Property 4, but
// varying it proves the invariant holds regardless of the post's content.
const filterIdArb = fc.constantFrom(
  "none",
  "sepia",
  "grayscale",
  "vintage",
  "cool",
  "not-a-real-filter",
  "",
);

const inputArb = fc.record({
  authorId: fc.uuid(),
  bytes: fc
    .uint8Array({ minLength: 0, maxLength: 64 })
    .map((u) => Buffer.from(u)),
  filterId: filterIdArb,
  caption: fc.option(fc.string(), { nil: null }),
  tags: fc.array(fc.string(), { maxLength: 8 }),
});

describe("Property 4: no partial posts (Req 2.4)", () => {
  // **Validates: Requirements 2.4**
  it("persists a Post if and only if the Cloudinary upload succeeds", async () => {
    await fc.assert(
      fc.asyncProperty(
        inputArb,
        // Decide per-run whether the upload succeeds, and with what URL.
        fc.boolean(),
        fc.webUrl(),
        async (input, uploadSucceeds, returnedUrl) => {
          // Track exactly how each injected dependency was called.
          let uploadCalls = 0;
          const persistArgs: Array<{
            authorId: string;
            imageUrl: string;
            caption: string | null;
            tags: string[];
            embedding: number[];
          }> = [];

          const uploadImage = async (bytes: Buffer, filterId: string) => {
            uploadCalls += 1;
            // Sanity: the core forwards the real bytes and filter through.
            expect(bytes).toBe(input.bytes);
            expect(filterId).toBe(input.filterId);
            if (!uploadSucceeds) {
              throw new Error("simulated Cloudinary failure");
            }
            return returnedUrl;
          };

          const persistPost = async (data: {
            authorId: string;
            imageUrl: string;
            caption: string | null;
            tags: string[];
            embedding: number[];
          }) => {
            persistArgs.push(data);
            return { id: `post_${persistArgs.length}` };
          };

          const result = await createPost(input, { uploadImage, persistPost });

          // The upload is always attempted exactly once.
          expect(uploadCalls).toBe(1);

          if (uploadSucceeds) {
            // Exactly one Post row, carrying the uploaded URL and inputs.
            expect(result.kind).toBe("created");
            expect(persistArgs).toHaveLength(1);
            expect(persistArgs[0].imageUrl).toBe(returnedUrl);
            expect(persistArgs[0].authorId).toBe(input.authorId);
            expect(persistArgs[0].caption).toBe(input.caption);
            expect(persistArgs[0].tags).toEqual(input.tags);
          } else {
            // THE CORE INVARIANT: a failed upload creates NO Post row.
            expect(result.kind).toBe("upload_failed");
            expect(persistArgs).toHaveLength(0);
          }
        },
      ),
      { numRuns: 500 },
    );
  });

  // A second property closes the other half of the "iff": even when the upload
  // succeeds, if the DB write itself throws there must still be NO successful
  // post — the result is a failure, not a silent partial success.
  //
  // **Validates: Requirements 2.4**
  it("reports failure (no created post) when persistence throws after a successful upload", async () => {
    await fc.assert(
      fc.asyncProperty(inputArb, fc.webUrl(), async (input, returnedUrl) => {
        const uploadImage = async () => returnedUrl;
        const persistPost = async () => {
          throw new Error("simulated database failure");
        };

        const result = await createPost(input, { uploadImage, persistPost });

        // The upload happened, but there is no "created" outcome: the user is
        // informed of failure and no partial post is reported as made.
        expect(result.kind).toBe("persist_failed");
        if (result.kind === "persist_failed") {
          expect(result.imageUrl).toBe(returnedUrl);
        }
      }),
      { numRuns: 200 },
    );
  });
});
