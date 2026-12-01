// Tests for the post-embedding helper (Task 8.1, Req 5.1 / 5.4).
//
// These cover THIS task's own logic: how the embed text is built from
// caption+tags, and — critically — the resilience guarantee that the helper
// NEVER throws and returns `null` whenever an embedding can't be produced
// (unconfigured key, API failure, timeout, empty response). That null is what
// lets post creation store an empty embedding and still succeed (Req 5.4).
//
// The taste-engine property tests (Properties 2/3/5) are Tasks 8.3-8.5 and are
// deliberately NOT here.
//
// The network call is injected, so nothing here touches a real API key or the
// network.

import { describe, it, expect } from "vitest";
import fc from "fast-check";

import { buildEmbeddingText, generatePostEmbedding } from "@/lib/embedding";

describe("buildEmbeddingText (Req 5.1)", () => {
  it("joins a caption with #-prefixed tags", () => {
    expect(buildEmbeddingText("Sunset at the pier", ["beach", "golden"])).toBe(
      "Sunset at the pier #beach #golden",
    );
  });

  it("uses only tags when there is no caption", () => {
    expect(buildEmbeddingText(null, ["coffee"])).toBe("#coffee");
  });

  it("uses only the caption when there are no tags", () => {
    expect(buildEmbeddingText("Just vibes", [])).toBe("Just vibes");
  });

  it("returns an empty string for a blank post", () => {
    expect(buildEmbeddingText(null, [])).toBe("");
    expect(buildEmbeddingText("   ", ["  "])).toBe("");
  });

  // Property: every non-blank tag appears in the output text, so no part of the
  // post's declared topic is silently dropped before embedding.
  it("includes every non-blank tag in the built text", () => {
    fc.assert(
      fc.property(
        fc.option(fc.string(), { nil: null }),
        fc.array(fc.string({ minLength: 1 }), { maxLength: 8 }),
        (caption, tags) => {
          const text = buildEmbeddingText(caption, tags);
          for (const tag of tags) {
            const clean = tag.trim();
            if (clean) {
              expect(text.includes(`#${clean}`)).toBe(true);
            }
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe("generatePostEmbedding resilience (Req 5.4 / Property 5)", () => {
  it("returns the vector on success", async () => {
    const vector = [0.1, 0.2, 0.3];
    const result = await generatePostEmbedding("hi", ["sky"], {
      isConfigured: () => true,
      fetchEmbedding: async () => vector,
    });
    expect(result).toEqual(vector);
  });

  it("returns null (never throws) when the API is not configured", async () => {
    const result = await generatePostEmbedding("hi", ["sky"], {
      isConfigured: () => false,
      fetchEmbedding: async () => {
        throw new Error("should not be called");
      },
    });
    expect(result).toBeNull();
  });

  it("returns null (never throws) when the API call fails", async () => {
    const result = await generatePostEmbedding("hi", ["sky"], {
      isConfigured: () => true,
      fetchEmbedding: async () => {
        throw new Error("simulated embedding API outage");
      },
    });
    expect(result).toBeNull();
  });

  it("returns null when the API returns an empty vector", async () => {
    const result = await generatePostEmbedding("hi", ["sky"], {
      isConfigured: () => true,
      fetchEmbedding: async () => [],
    });
    expect(result).toBeNull();
  });

  it("returns null for a blank post without calling the API", async () => {
    let called = false;
    const result = await generatePostEmbedding(null, [], {
      isConfigured: () => true,
      fetchEmbedding: async () => {
        called = true;
        return [1];
      },
    });
    expect(result).toBeNull();
    expect(called).toBe(false);
  });

  // The core resilience property: whatever the provider does — succeed, throw,
  // or return junk — generatePostEmbedding resolves and never rejects.
  it("never rejects, for any provider behaviour", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.option(fc.string(), { nil: null }),
        fc.array(fc.string(), { maxLength: 6 }),
        fc.oneof(
          fc
            .array(fc.double({ noNaN: true }), { maxLength: 8 })
            .map((v) => ({ throws: false as const, vector: v })),
          fc.constant({ throws: true as const }),
        ),
        async (caption, tags, behaviour) => {
          const result = await generatePostEmbedding(caption, tags, {
            isConfigured: () => true,
            fetchEmbedding: async (): Promise<number[]> => {
              if (behaviour.throws) {
                throw new Error("boom");
              }
              return behaviour.vector;
            },
          });
          // Either a non-empty vector or null — but always a resolved value.
          expect(result === null || Array.isArray(result)).toBe(true);
        },
      ),
      { numRuns: 300 },
    );
  });
});
