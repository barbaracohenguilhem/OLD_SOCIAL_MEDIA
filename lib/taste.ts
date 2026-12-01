// The per-user taste engine (Task 8.2, Req 5.2 / 5.3 / 5.4).
//
// WHAT THIS DOES
// --------------
// Every user has at most one `UserTaste` row: a running-average taste VECTOR
// (Float[]), a TAG-WEIGHT map (how often each tag showed up in what they liked
// or searched), and an INTERACTION COUNT. Each time the user likes a post or
// runs a search, we fold that one interaction into their taste:
//
//   - the post's / query's embedding nudges the taste vector, and
//   - its tags each get a +1 bump in the tag-weight map.
//
// After two interactions with embeddings, the vector is non-empty and points
// toward the content the user engaged with (Req 5.3 / Property 3). Discovery
// (Task 9) later ranks posts by closeness to this vector, falling back to the
// tag weights for cold-start users or posts without embeddings.
//
// TASTE FROM OWN INTERACTIONS ONLY (Property 2 / Req 5.2)
// ------------------------------------------------------
// Everything here is scoped to a single `userId`: the orchestrators read and
// write exactly one user's `UserTaste` row and are handed only that user's
// interaction (the post they liked, the query they typed). No other user's or
// advertiser's data is ever an input, so a user's taste vector is a pure
// function of that same user's likes and searches.
//
// THE AVERAGING SCHEME (read this before changing the math)
// ---------------------------------------------------------
// The taste vector is the simple running average of the embedding vectors of
// the content the user interacted with. The classic incremental form is:
//
//     vector_new = (vector_old * n + embedding) / (n + 1)
//
// ...but `n` here is NOT the total interaction count. A like or search may have
// NO embedding (empty caption+tags, or the embedding API was unavailable — the
// Req 5.4 fallback). Those interactions must still bump tag weights and the
// interaction count, but they must NOT be averaged into the vector, because
// there is no vector to average in. Dividing by the wrong count would corrupt
// the average (pull it toward zero) and break Req 5.3.
//
// So we track TWO counts:
//
//   - `interactionCount`  — every like/search, embedding or not. This is the
//                           user-facing "how active are you" number and what
//                           Property 3's "two interactions" is measured in.
//   - `vectorSampleCount` — only interactions that CONTRIBUTED an embedding to
//                           the vector average. This is the `n` in the formula.
//
// `vectorSampleCount` is derived, not stored on its own column: it equals the
// number of embedding-bearing interactions so far. We persist it inside the
// `tagWeights` JSON under a reserved key (see VECTOR_SAMPLE_COUNT_KEY) so no
// schema change is needed and the existing `UserTaste` row shape is untouched.
// It is stripped back out whenever we expose the public tag weights.
//
// Dimension mismatches are handled defensively: if a new embedding's length
// differs from the stored vector's (e.g. the embedding model changed), we keep
// the longer/!-newer vector rather than averaging incompatible lengths — the
// update still succeeds and tag weights still move, honouring Req 5.4's "never
// fail the action" spirit.
//
// TESTABILITY
// -----------
// `updateTaste` is a pure function (old state + interaction -> new state) with
// no I/O, so the property tests in 8.3-8.5 can drive it directly. The
// orchestrators (`recordLikeInteraction`, `recordSearchInteraction`) take their
// database reads/writes and their embedding generator as injected dependencies,
// in the same style as lib/social.ts / lib/createPost.ts, so they can be tested
// with in-memory stubs and no live database or embedding API.

// ---------------------------------------------------------------------------
// Data shapes
// ---------------------------------------------------------------------------

/** A user's tag weights: tag -> accumulated weight. */
export type TagWeights = Record<string, number>;

/**
 * The persisted taste state for one user, mirroring the `UserTaste` row
 * (minus the id/userId plumbing). `tagWeights` here is the PUBLIC map — the
 * reserved internal bookkeeping key is never part of this shape.
 */
export interface TasteState {
  /** Running-average taste vector; `[]` until the first embedding lands. */
  vector: number[];
  /** Public tag-weight map (tag -> weight). */
  tagWeights: TagWeights;
  /** Every like/search counted, embedding or not (Property 3's "two"). */
  interactionCount: number;
}

/**
 * One interaction to fold into a user's taste: the tags involved and, when
 * available, the embedding of the liked post / search query. A `null` embedding
 * is the Req 5.4 fallback — tags still move, the vector is left intact.
 */
export interface TasteInteraction {
  /** Tags of the liked post, or tokens derived from a search query. */
  tags: string[];
  /** The interaction's embedding, or `null` when none could be produced. */
  embedding: number[] | null;
}

/**
 * The empty starting taste for a user who has never interacted (cold start).
 */
export function emptyTaste(): TasteState {
  return { vector: [], tagWeights: {}, interactionCount: 0 };
}

// ---------------------------------------------------------------------------
// Internal bookkeeping stored inside tagWeights JSON (see the header note)
// ---------------------------------------------------------------------------

/**
 * Reserved key under which we stash `vectorSampleCount` inside the persisted
 * `tagWeights` JSON. Prefixed with a NUL-ish sentinel that can never be a real
 * hashtag, so it cannot collide with a user tag. Stripped from all public views.
 */
export const VECTOR_SAMPLE_COUNT_KEY = "\u0000vectorSampleCount";

/**
 * Split a RAW persisted tagWeights JSON (which may contain the reserved
 * bookkeeping key) into the public tag weights and the vector sample count.
 * Tolerant of a missing/garbage stored value — treats it as zero / empty.
 */
function readRawTagWeights(raw: unknown): {
  tagWeights: TagWeights;
  vectorSampleCount: number;
} {
  // Null-prototype accumulator: a stored tag named "__proto__" (a legal own key
  // in the persisted JSON) must round-trip back as a plain data key, not mutate
  // the accumulator's prototype. Likewise "constructor"/"toString"/etc. are
  // just ordinary keys here.
  const tagWeights: TagWeights = Object.create(null);
  let vectorSampleCount = 0;

  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
      if (key === VECTOR_SAMPLE_COUNT_KEY) {
        if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
          vectorSampleCount = Math.floor(value);
        }
        continue;
      }
      if (typeof value === "number" && Number.isFinite(value)) {
        tagWeights[key] = value;
      }
    }
  }

  return { tagWeights, vectorSampleCount };
}

/**
 * Re-attach the bookkeeping key to a public tag-weight map, producing the RAW
 * object to persist back into the `tagWeights` JSON column.
 */
function writeRawTagWeights(
  tagWeights: TagWeights,
  vectorSampleCount: number,
): TagWeights {
  // Build on a null-prototype object so a tag named "__proto__" becomes a real
  // own key (not a prototype mutation) before JSON persistence. JSON.stringify
  // treats a null-prototype object exactly like a plain one, so the Prisma
  // `Json` column still stores an ordinary object.
  const out: TagWeights = Object.assign(Object.create(null), tagWeights);
  out[VECTOR_SAMPLE_COUNT_KEY] = vectorSampleCount;
  return out;
}

// ---------------------------------------------------------------------------
// The pure update (the heart of Req 5.2 / 5.3 / 5.4)
// ---------------------------------------------------------------------------

/**
 * The internal taste state we actually compute over: the public `TasteState`
 * plus the derived `vectorSampleCount` (the `n` in the running average).
 */
export interface InternalTasteState extends TasteState {
  /** How many embedding-bearing interactions are averaged into `vector`. */
  vectorSampleCount: number;
}

/**
 * Bump every tag in `tags` by +1 in a COPY of `weights`. Blank tags ignored.
 *
 * The copy is a NULL-PROTOTYPE object (`Object.create(null)`), so reading
 * `next[clean]` can never surface an inherited `Object.prototype` member. A tag
 * literally named "constructor", "toString", "hasOwnProperty", "valueOf", or
 * "__proto__" would otherwise read a function (or the prototype) through the
 * `??` and yield `NaN` — or, for "__proto__", silently fail to store a plain
 * key — corrupting the weight and risking prototype pollution. With a null
 * prototype every key behaves like a plain data entry, so these names count
 * correctly and identically to any other tag. The result still JSON-serializes
 * to an ordinary object for the Prisma `Json` column (a null prototype does not
 * change `JSON.stringify` output).
 */
function bumpTagWeights(weights: TagWeights, tags: string[]): TagWeights {
  const next: TagWeights = Object.assign(Object.create(null), weights);
  for (const tag of tags) {
    const clean = tag.trim();
    if (!clean) continue;
    const current = Object.hasOwn(next, clean) ? next[clean] : 0;
    next[clean] = current + 1;
  }
  return next;
}

/**
 * Fold the embedding into the running-average vector.
 *
 *   vector_new = (vector_old * n + embedding) / (n + 1)
 *
 * where `n` is `vectorSampleCount` (embedding-bearing interactions only).
 * The very first embedding (n === 0) becomes the vector verbatim. A dimension
 * mismatch is handled defensively: we do not average vectors of different
 * lengths — we adopt the new embedding as the vector and reset the sample count
 * to 1, so the average stays well-defined after a model/dimension change.
 */
function foldVector(
  oldVector: number[],
  sampleCount: number,
  embedding: number[],
): { vector: number[]; sampleCount: number } {
  // First-ever embedding, or recovering from an empty/zeroed vector.
  if (sampleCount === 0 || oldVector.length === 0) {
    return { vector: [...embedding], sampleCount: 1 };
  }

  // Defensive: never average vectors of differing dimensions. Adopt the new one.
  if (oldVector.length !== embedding.length) {
    return { vector: [...embedding], sampleCount: 1 };
  }

  const n = sampleCount;
  const vector = oldVector.map((v, i) => (v * n + embedding[i]) / (n + 1));
  return { vector, sampleCount: n + 1 };
}

/**
 * The pure taste update: given the current internal state and one interaction,
 * return the new internal state. No I/O. This is the function the property
 * tests (8.3-8.5) exercise directly.
 *
 * Rules:
 *   - `interactionCount` always increments (every like/search counts).
 *   - Tag weights always bump by +1 per tag (this is the fallback path too, and
 *     it runs whether or not there is an embedding — Req 5.4 / Property 5).
 *   - The vector is averaged in ONLY when `embedding` is a non-empty array, and
 *     only `vectorSampleCount` tracks that average's denominator, so a missing
 *     embedding never corrupts the vector (Req 5.3 stays intact).
 */
export function updateTaste(
  state: InternalTasteState,
  interaction: TasteInteraction,
): InternalTasteState {
  const tagWeights = bumpTagWeights(state.tagWeights, interaction.tags);
  const interactionCount = state.interactionCount + 1;

  const hasEmbedding =
    Array.isArray(interaction.embedding) && interaction.embedding.length > 0;

  if (!hasEmbedding) {
    // Fallback path: tags and the interaction count move; the vector is left
    // exactly as it was, and its sample count is unchanged.
    return {
      vector: state.vector,
      tagWeights,
      interactionCount,
      vectorSampleCount: state.vectorSampleCount,
    };
  }

  const folded = foldVector(
    state.vector,
    state.vectorSampleCount,
    interaction.embedding as number[],
  );

  return {
    vector: folded.vector,
    tagWeights,
    interactionCount,
    vectorSampleCount: folded.sampleCount,
  };
}

// ---------------------------------------------------------------------------
// Persistence seam (injected so the orchestrators stay testable)
// ---------------------------------------------------------------------------

/** The RAW persisted row we read back (tagWeights still has bookkeeping key). */
export interface StoredTaste {
  vector: number[];
  /** RAW JSON as stored — may include VECTOR_SAMPLE_COUNT_KEY. */
  tagWeights: unknown;
  interactionCount: number;
}

/** What we write back to the `UserTaste` row. */
export interface TasteUpsert {
  vector: number[];
  /** RAW JSON to persist — includes VECTOR_SAMPLE_COUNT_KEY. */
  tagWeights: TagWeights;
  interactionCount: number;
}

/**
 * The database operations the orchestrators need, scoped to ONE user (Req 5.2).
 * The Server Action / search path wires in real Prisma calls; tests wire in
 * in-memory stubs.
 */
export interface TasteStoreDeps {
  /** Load this user's taste row, or `null` if they have none yet. */
  loadTaste: (userId: string) => Promise<StoredTaste | null>;
  /** Create or update this user's taste row (upsert on the unique userId). */
  saveTaste: (userId: string, data: TasteUpsert) => Promise<void>;
}

/** An embedding generator, matching lib/embedding.ts's `generatePostEmbedding`. */
export type GenerateEmbedding = (
  caption: string | null,
  tags: string[],
) => Promise<number[] | null>;

/**
 * Decode a stored `UserTaste` row (or its absence) into the PUBLIC taste state
 * — the vector plus the public tag weights, with the reserved bookkeeping key
 * stripped out. This is what Discovery (Task 9) reads to rank: it never needs
 * the internal `vectorSampleCount`. A missing row is cold start (empty taste).
 */
export function publicTasteFromStored(stored: StoredTaste | null): TasteState {
  if (!stored) return emptyTaste();
  const { tagWeights } = readRawTagWeights(stored.tagWeights);
  return {
    vector: Array.isArray(stored.vector) ? stored.vector : [],
    tagWeights,
    interactionCount:
      typeof stored.interactionCount === "number" ? stored.interactionCount : 0,
  };
}

/** Decompose a stored row (or absence) into the internal working state. */
function toInternalState(stored: StoredTaste | null): InternalTasteState {
  if (!stored) {
    return { ...emptyTaste(), vectorSampleCount: 0 };
  }
  const { tagWeights, vectorSampleCount } = readRawTagWeights(stored.tagWeights);
  return {
    vector: Array.isArray(stored.vector) ? stored.vector : [],
    tagWeights,
    interactionCount:
      typeof stored.interactionCount === "number" ? stored.interactionCount : 0,
    vectorSampleCount,
  };
}

/** Compose the internal state back into the RAW row to persist. */
function toUpsert(state: InternalTasteState): TasteUpsert {
  return {
    vector: state.vector,
    tagWeights: writeRawTagWeights(state.tagWeights, state.vectorSampleCount),
    interactionCount: state.interactionCount,
  };
}

/**
 * The shared core: load the user's taste, fold in one interaction, save it.
 * Scoped strictly to `userId` (Req 5.2). Returns the new PUBLIC taste state
 * (bookkeeping stripped) so callers / tests can assert on it.
 */
async function applyInteraction(
  userId: string,
  interaction: TasteInteraction,
  deps: TasteStoreDeps,
): Promise<TasteState> {
  const stored = await deps.loadTaste(userId);
  const current = toInternalState(stored);
  const next = updateTaste(current, interaction);
  await deps.saveTaste(userId, toUpsert(next));
  return {
    vector: next.vector,
    tagWeights: next.tagWeights,
    interactionCount: next.interactionCount,
  };
}

// ---------------------------------------------------------------------------
// Public entry points: record a like, record a search
// ---------------------------------------------------------------------------

/** The liked post's embedding + tags, as loaded from the Post row. */
export interface LikedPost {
  embedding: number[] | null;
  tags: string[];
}

export interface RecordLikeDeps extends TasteStoreDeps {
  /** Load the liked post's embedding + tags, or `null` if it's gone. */
  loadPost: (postId: string) => Promise<LikedPost | null>;
}

/**
 * Record a LIKE into the acting user's taste (Req 5.2 / 5.3).
 *
 * The liked post already carries an embedding (generated at post creation,
 * Task 8.1) and tags, so we reuse them directly — no embedding API call is
 * needed on the like path. If the post has no embedding (the API was down when
 * it was created), only tag weights move, which is exactly the Req 5.4 fallback.
 *
 * Best-effort by contract: this is invoked from `emitTasteSignal` in
 * lib/social.ts, which already swallows and logs any throw so the like itself
 * never fails. We still guard a missing post as a benign no-op.
 */
export async function recordLikeInteraction(
  userId: string,
  postId: string,
  deps: RecordLikeDeps,
): Promise<TasteState | null> {
  const post = await deps.loadPost(postId);
  if (!post) return null; // Post vanished; nothing to learn from.

  return applyInteraction(
    userId,
    {
      tags: post.tags ?? [],
      embedding: post.embedding && post.embedding.length > 0 ? post.embedding : null,
    },
    deps,
  );
}

export interface RecordSearchDeps extends TasteStoreDeps {
  /**
   * Turn the search query into an embedding (reuse lib/embedding.ts's
   * `generatePostEmbedding`, passing the query as the "caption"). Returns `null`
   * when the embedding API is unavailable — the Req 5.4 fallback, where only
   * tag weights move.
   */
  generateEmbedding: GenerateEmbedding;
}

/**
 * Derive tag-like tokens from a free-text search query. We split on whitespace
 * and commas, strip a leading '#', lowercase, and drop blanks. This gives the
 * tag-weight fallback something meaningful to bump even when the embedding API
 * is down, and mirrors how a user would tag the same concept.
 *
 *   "Sunset #Beach, golden" -> ["sunset", "beach", "golden"]
 */
export function searchQueryToTags(query: string): string[] {
  return query
    .split(/[\s,]+/)
    .map((t) => t.trim().replace(/^#+/, "").toLowerCase())
    .filter((t) => t.length > 0);
}

/**
 * Record a SEARCH into the acting user's taste (Req 5.2 / 5.3 / 8.2).
 *
 * This is the reusable entry point Task 12.1's search UI will call once it
 * exists — the path is built and testable now even without a search screen.
 * We derive tags from the query and ask the embedding generator for a vector of
 * the query text; a `null` vector (API down) falls back to tag weights only
 * (Req 5.4). Scoped strictly to `userId` (Req 5.2).
 */
export async function recordSearchInteraction(
  userId: string,
  query: string,
  deps: RecordSearchDeps,
): Promise<TasteState | null> {
  const trimmed = query.trim();
  if (!trimmed) return null; // Nothing searched; nothing to learn.

  const tags = searchQueryToTags(trimmed);
  // Pass the raw query as the "caption" so the query text drives the embedding;
  // tags are passed through too so the embedded text matches how posts embed.
  const embedding = await deps.generateEmbedding(trimmed, tags);

  return applyInteraction(
    userId,
    { tags, embedding: embedding && embedding.length > 0 ? embedding : null },
    deps,
  );
}
