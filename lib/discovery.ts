// Discovery ranking — the "museum of your taste" ordering (Task 9.1, Req 6.1/6.2/6.3).
//
// WHAT THIS DOES
// --------------
// Given ONE user's taste (their running-average vector + tag-weight map, from
// lib/taste.ts) and a list of candidate PUBLIC posts, produce a ranked ordering
// for the Discovery grid. The ordering is decided by three tiers, in this
// priority:
//
//   1. COSINE SIMILARITY (the warm path, Req 6.1). When the user has a non-empty
//      taste vector and a candidate carries a non-empty embedding of the SAME
//      dimension, score the candidate by the cosine similarity between the two
//      vectors. Higher = closer to the user's taste = ranked higher.
//
//   2. TAG-WEIGHT OVERLAP (the cold-start / no-embedding path, Req 6.2). When
//      the user has no usable vector, OR a candidate has no usable embedding,
//      score it by the sum of the user's tag weights over the tags present on
//      the post. A user who liked lots of "sunset" posts ranks "sunset" posts
//      up even before their vector is meaningful.
//
//   3. RECENCY FALLBACK. A fully cold-start user (empty vector AND empty tag
//      weights) has no signal at all, so we fall back to newest-first. The grid
//      is still populated and still relevant (the freshest public photos),
//      never empty or arbitrary.
//
// WHY THERE CAN BE NO PAID PLACEMENT (Req 6.3 / Property 1)
// --------------------------------------------------------
// This is STRUCTURAL, not a policy checkbox. The only inputs to a candidate's
// score are: the candidate's embedding, its tags, its createdAt, and the user's
// own taste. The `DiscoveryCandidate` type below has NO field for payment,
// sponsorship, a "promoted" flag, a bid, or any advertiser signal — so there is
// nowhere for such a signal to enter, and no branch in the ranking that could
// read one. A post cannot be ordered up or included because someone paid,
// because "someone paid" is not a representable fact in this module. Task 9.3's
// property test drives this function with arbitrary candidates and asserts the
// ordering is invariant to any extra fields callers might carry alongside.
//
// PURITY / TESTABILITY
// --------------------
// Everything here is a pure function of its arguments: same taste + same
// candidates => same ranking. No I/O, no clock, no global state (recency uses
// the candidate's own `createdAt`, injected by the caller). The page wires in
// real Prisma rows; tests pass plain objects — the same dependency-injection
// style as lib/taste.ts / lib/social.ts.

import type { TasteState } from "./taste";

// ---------------------------------------------------------------------------
// Data shapes
// ---------------------------------------------------------------------------

/**
 * One public post considered for Discovery. Deliberately minimal: the ONLY
 * fields are the ranking signals (embedding, tags, createdAt) plus the id used
 * to join back to the full post for rendering.
 *
 * There is intentionally NO `sponsored`, `promoted`, `paid`, `bid`, `ad`, or
 * any advertiser field — see the header note. Adding one would be the only way
 * to make paid placement representable, and it is absent by design (Property 1).
 */
export interface DiscoveryCandidate {
  /** Post id, used to map the ranked order back onto full post data. */
  id: string;
  /** The post's embedding, or `null`/empty when none was produced (Req 5.4). */
  embedding: number[] | null;
  /** The post's tags (drive the cold-start tag-weight tier). */
  tags: string[];
  /** When the post was created; the recency fallback's only time source. */
  createdAt: Date;
}

/** Which tier decided a ranked item's score — kept so Task 9.2 can explain it. */
export type DiscoveryTier = "cosine" | "tags" | "recency";

/**
 * A candidate plus how it was scored. The `tier` and `score` (and the matched
 * tags) are the raw material Task 9.2 turns into a per-item "Why this?" reason;
 * we surface them now but keep them minimal and do no explaining here.
 */
export interface RankedCandidate {
  id: string;
  /** Which ranking tier produced `score` for this item. */
  tier: DiscoveryTier;
  /** The numeric score within its tier (cosine, tag-weight sum, or timestamp). */
  score: number;
  /**
   * For the tag tier: the user's tags that this post matched (the overlap that
   * earned its score). Empty for the cosine and recency tiers. Handy for 9.2.
   */
  matchedTags: string[];
}

// ---------------------------------------------------------------------------
// Vector math
// ---------------------------------------------------------------------------

/**
 * Cosine similarity of two equal-length vectors, in [-1, 1].
 *
 * Guarded against the degenerate cases so it NEVER returns NaN:
 *   - mismatched lengths  -> 0 (not comparable),
 *   - either vector empty -> 0,
 *   - either vector all-zeros (zero magnitude) -> 0.
 * Returning 0 (rather than NaN) keeps the sort total and well-defined: a
 * non-comparable or degenerate pair simply scores as "no similarity".
 */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) return 0;

  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }

  const denom = Math.sqrt(magA) * Math.sqrt(magB);
  if (denom === 0) return 0; // zero-magnitude vector: avoid divide-by-zero / NaN

  // Cosine is mathematically in [-1, 1], but floating-point rounding (worst for
  // subnormal magnitudes, where dot and denom lose precision) can nudge the
  // ratio a hair past ±1. Clamp so the score is always a well-bounded number.
  const sim = dot / denom;
  if (sim > 1) return 1;
  if (sim < -1) return -1;
  return sim;
}

/** True when a vector exists and has at least one element. */
function isUsableVector(v: number[] | null | undefined): v is number[] {
  return Array.isArray(v) && v.length > 0;
}

/**
 * Sum of the user's tag weights over the tags present on a post, plus the list
 * of tags that actually matched. Tags are compared after trimming so stored and
 * weighted tags line up the way lib/taste.ts bumps them.
 */
function tagOverlapScore(
  tagWeights: TasteState["tagWeights"],
  tags: string[],
): { score: number; matchedTags: string[] } {
  let score = 0;
  const matchedTags: string[] = [];
  for (const raw of tags) {
    const tag = raw.trim();
    if (!tag) continue;
    // `tagWeights` may be a null-prototype object (see lib/taste.ts); use a
    // hasOwn guard rather than membership that could read the prototype chain.
    const weight = Object.hasOwn(tagWeights, tag) ? tagWeights[tag] : 0;
    if (typeof weight === "number" && weight > 0) {
      score += weight;
      matchedTags.push(tag);
    }
  }
  return { score, matchedTags };
}

// ---------------------------------------------------------------------------
// The ranking
// ---------------------------------------------------------------------------

/**
 * Rank Discovery candidates for a user. Pure function; see the header for the
 * three-tier scheme and the no-paid-placement guarantee.
 *
 * The ordering rule:
 *   - If the user has a usable taste vector, every candidate with a usable,
 *     same-dimension embedding is scored by cosine similarity and sorted FIRST,
 *     highest-similarity on top (Req 6.1).
 *   - Candidates the cosine tier can't score (user has no vector, or the post
 *     has no / wrong-dimension embedding) fall to the tag tier: scored by
 *     tag-weight overlap, sorted after the cosine group, highest overlap first
 *     (Req 6.2).
 *   - Candidates with neither signal (no vector AND no tag overlap) fall to the
 *     recency tier: newest first, placed last.
 * Within every tier, ties break by recency (newer first) then by id, so the
 * order is deterministic and stable.
 */
export function rankDiscovery(
  taste: TasteState,
  candidates: DiscoveryCandidate[],
): RankedCandidate[] {
  const userHasVector = isUsableVector(taste.vector);
  const tagWeights = taste.tagWeights ?? {};

  const ranked: Array<RankedCandidate & { createdAtMs: number }> =
    candidates.map((c) => {
      const createdAtMs = c.createdAt.getTime();

      // Tier 1: cosine, when BOTH sides have a usable, same-dimension vector.
      if (
        userHasVector &&
        isUsableVector(c.embedding) &&
        c.embedding.length === taste.vector.length
      ) {
        return {
          id: c.id,
          tier: "cosine" as const,
          score: cosineSimilarity(taste.vector, c.embedding),
          matchedTags: [],
          createdAtMs,
        };
      }

      // Tier 2: tag-weight overlap, when the user has any weighted tag the post
      // shares. Applies to cold-start users and to posts without embeddings.
      const { score, matchedTags } = tagOverlapScore(tagWeights, c.tags);
      if (score > 0) {
        return {
          id: c.id,
          tier: "tags" as const,
          score,
          matchedTags,
          createdAtMs,
        };
      }

      // Tier 3: recency fallback — no taste signal at all for this item.
      return {
        id: c.id,
        tier: "recency" as const,
        score: createdAtMs,
        matchedTags: [],
        createdAtMs,
      };
    });

  // Tier priority for the final order: cosine results on top, then tag matches,
  // then the recency fallback. This keeps "closest to your taste" first while
  // never leaving the grid empty for a brand-new user.
  const tierRank: Record<DiscoveryTier, number> = {
    cosine: 0,
    tags: 1,
    recency: 2,
  };

  ranked.sort((a, b) => {
    if (a.tier !== b.tier) return tierRank[a.tier] - tierRank[b.tier];
    // Same tier: higher score first (for recency the score IS the timestamp).
    if (b.score !== a.score) return b.score - a.score;
    // Deterministic tie-breaks: newer first, then id for total stability.
    if (b.createdAtMs !== a.createdAtMs) return b.createdAtMs - a.createdAtMs;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  return ranked.map(({ createdAtMs: _createdAtMs, ...rest }) => rest);
}

// ---------------------------------------------------------------------------
// Per-item explainability (Task 9.2, Req 6.4 / Property 6)
// ---------------------------------------------------------------------------

/**
 * The plain-language "Why this?" explanation for one Discovery item, plus the
 * structured pieces it was built from. Req 6.4: for any item the system must be
 * able to name, in plain language, which of the VIEWER'S OWN interactions caused
 * it to surface.
 *
 * Every field here is derived ONLY from the user's own taste signals — the
 * ranking `tier`, the user's matched tags, and whether they are still cold
 * start. There is deliberately no payment/sponsorship input anywhere (none
 * exists in this module), which is exactly why `noAds` can always be true
 * (Property 1 / Property 2 / Property 6).
 */
export interface DiscoveryExplanation {
  /** Which ranking signal surfaced the item — the cause, in one word. */
  tier: DiscoveryTier;
  /**
   * The user's own tags that pulled the item in (tag tier only; empty
   * otherwise). Named back to the user so the reason is concrete.
   */
  matchedTags: string[];
  /** The plain-language reason, naming the causing interaction(s). Never empty. */
  reason: string;
  /**
   * The honest "no one paid for this" truth, always true: a post can only
   * surface from the viewer's own taste, so there is no paid placement to hide.
   */
  noAds: true;
  /** A short, honest line stating the no-ads truth for inline display. */
  noAdsReason: string;
}

/** Join tags as "#a", "#a and #b", or "#a, #b, and #c" for readable prose. */
function formatTagList(tags: string[]): string {
  const hashed = tags.map((t) => `#${t}`);
  if (hashed.length === 1) return hashed[0];
  if (hashed.length === 2) return `${hashed[0]} and ${hashed[1]}`;
  return `${hashed.slice(0, -1).join(", ")}, and ${hashed[hashed.length - 1]}`;
}

/** The constant, honest "no ads" line shown alongside every item's reason. */
const NO_ADS_REASON =
  "No one paid for this to appear — it surfaced from your own taste. No ads, ever.";

/**
 * Produce the plain-language "Why this?" explanation for a ranked Discovery
 * item (Task 9.2, Req 6.4). Pure: a function of the ranked item and the
 * viewer's taste only, so Property 6 (Task 9.4) can assert that EVERY item
 * yields a non-empty reason naming the causing interaction(s).
 *
 * The reason is chosen by the tier that surfaced the item:
 *   - cosine: it's close to the mix of photos the user has liked/searched. If
 *     the item also shares weighted tags we could name them, but the cosine
 *     tier carries no matchedTags, so we speak to the taste vector itself.
 *   - tags:   it shares one or more tags the user has engaged with before; we
 *     name those specific tags (the user's own signal).
 *   - recency: the honest cold-start case — no taste signal yet, so we say so
 *     and invite the user to like a few photos to tune the grid.
 */
export function explainDiscoveryItem(
  ranked: Pick<RankedCandidate, "tier" | "matchedTags">,
  taste: TasteState,
): DiscoveryExplanation {
  const matchedTags = ranked.matchedTags ?? [];

  let reason: string;
  switch (ranked.tier) {
    case "cosine":
      reason =
        "Because it's similar to photos you've already liked and searched for.";
      break;
    case "tags":
      reason =
        matchedTags.length > 0
          ? `Because you've engaged with ${formatTagList(matchedTags)} before.`
          : "Because it matches tags you've engaged with before.";
      break;
    case "recency":
    default:
      reason =
        (taste.interactionCount ?? 0) > 0
          ? "You're just getting started — here's something recent while we learn your taste. Like a few more photos and this will tune to what you love."
          : "You're just getting started — here's something recent. Like a few photos and this grid will tune to your taste.";
      break;
  }

  return {
    tier: ranked.tier,
    matchedTags,
    reason,
    noAds: true,
    noAdsReason: NO_ADS_REASON,
  };
}
