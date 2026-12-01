// Unit + property tests for the pure search helpers (Task 12.1, Req 8.2).
//
// These cover the query-normalization and match rule only — the pure core of
// lib/search.ts. The taste side (how a search feeds the taste profile) is
// already covered by the taste property tests (8.3–8.5) and the
// recordSearchInteraction entry point; we do NOT duplicate that here.
//
// Everything is in-memory; no database, no network.

import { describe, it, expect } from "vitest";
import fc from "fast-check";

import {
  normalizeSearchQuery,
  searchTagCandidates,
  buildSearchWhere,
  postMatchesQuery,
} from "@/lib/search";

describe("normalizeSearchQuery", () => {
  it("collapses internal whitespace and trims", () => {
    expect(normalizeSearchQuery("  Sunset   Beach ")).toBe("Sunset Beach");
    expect(normalizeSearchQuery("golden\thour")).toBe("golden hour");
  });

  it("returns empty string for blank / whitespace-only input", () => {
    expect(normalizeSearchQuery("")).toBe("");
    expect(normalizeSearchQuery("   ")).toBe("");
    expect(normalizeSearchQuery("\n\t ")).toBe("");
  });

  it("is idempotent: normalizing twice equals normalizing once", () => {
    fc.assert(
      fc.property(fc.string(), (raw) => {
        const once = normalizeSearchQuery(raw);
        expect(normalizeSearchQuery(once)).toBe(once);
      }),
      { numRuns: 300 },
    );
  });
});

describe("searchTagCandidates", () => {
  it("includes whole term, each word, lowercased, and strips '#'", () => {
    const cands = searchTagCandidates("Sunset #Beach");
    expect(cands).toContain("sunset");
    expect(cands).toContain("beach"); // from "#Beach" -> "Beach" -> "beach"
    expect(cands).toContain("Sunset #Beach"); // whole term
  });

  it("is empty for a blank normalized query", () => {
    expect(searchTagCandidates("")).toEqual([]);
  });

  it("has no duplicate entries", () => {
    fc.assert(
      fc.property(fc.string(), (raw) => {
        const normalized = normalizeSearchQuery(raw);
        const cands = searchTagCandidates(normalized);
        expect(new Set(cands).size).toBe(cands.length);
      }),
      { numRuns: 300 },
    );
  });
});

describe("buildSearchWhere", () => {
  it("returns null for a blank query (so the page shows the initial state)", () => {
    expect(buildSearchWhere("")).toBeNull();
  });

  it("builds a caption-OR-tags filter for a real term", () => {
    const where = buildSearchWhere("sunset");
    expect(where).not.toBeNull();
    // caption: case-insensitive contains
    expect(where!.OR).toBeDefined();
    const [captionClause, tagClause] = where!.OR as Array<Record<string, unknown>>;
    expect(captionClause).toEqual({
      caption: { contains: "sunset", mode: "insensitive" },
    });
    // tags: hasSome a non-empty candidate list including the term
    const tags = (tagClause.tags as { hasSome: string[] }).hasSome;
    expect(tags).toContain("sunset");
    expect(tags.length).toBeGreaterThan(0);
  });
});

describe("postMatchesQuery", () => {
  it("matches on a caption substring, case-insensitively", () => {
    expect(
      postMatchesQuery({ caption: "A golden Sunset over the bay", tags: [] }, "sunset"),
    ).toBe(true);
    expect(postMatchesQuery({ caption: "No match here", tags: [] }, "sunset")).toBe(
      false,
    );
  });

  it("matches on a tag, case-insensitively, including '#'-prefixed terms", () => {
    expect(postMatchesQuery({ caption: null, tags: ["Sunset", "sky"] }, "sunset")).toBe(
      true,
    );
    expect(postMatchesQuery({ caption: null, tags: ["beach"] }, "#Beach")).toBe(true);
  });

  it("matches any word of a multi-word query against a single tag", () => {
    expect(
      postMatchesQuery({ caption: null, tags: ["beach"] }, "sunset beach"),
    ).toBe(true);
  });

  it("does not match when neither caption nor tags contain the term", () => {
    expect(
      postMatchesQuery({ caption: "mountains at dawn", tags: ["hiking"] }, "ocean"),
    ).toBe(false);
  });

  it("never matches a blank query", () => {
    fc.assert(
      fc.property(
        fc.record({
          caption: fc.option(fc.string(), { nil: null }),
          tags: fc.array(fc.string(), { maxLength: 5 }),
        }),
        (post) => {
          expect(postMatchesQuery(post, "")).toBe(false);
        },
      ),
      { numRuns: 200 },
    );
  });

  it("a post tagged exactly with a one-word query always matches", () => {
    fc.assert(
      fc.property(
        fc
          .string({ minLength: 1, maxLength: 12 })
          // a single non-whitespace, non-'#'-leading token
          .filter((s) => s.trim().length > 0 && !/\s/.test(s) && !s.startsWith("#")),
        (word) => {
          const normalized = normalizeSearchQuery(word);
          // Tag stored in original case; query may differ in case.
          expect(
            postMatchesQuery({ caption: null, tags: [word] }, normalized),
          ).toBe(true);
        },
      ),
      { numRuns: 300 },
    );
  });
});
