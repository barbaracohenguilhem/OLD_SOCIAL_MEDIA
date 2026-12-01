// Post embeddings — the "fingerprint" layer behind discovery (Task 8.1, Req 5.1 / 5.4).
//
// WHAT THIS DOES
// --------------
// A post's caption and tags are turned into a list of numbers (a "vector", or
// `Float[]`) that captures what the post is *about*. Two posts about the same
// thing get vectors that point in a similar direction, which is what later lets
// Discovery rank posts by how close they are to a user's taste (Task 9).
//
// Per the design, we embed the caption+tags TEXT (not the raw pixels): it is
// far simpler and cheaper than image embeddings and still delivers a real
// "museum of taste". Tags remain the explainable instant layer and the fallback.
//
// PROVIDER (the one concrete choice, Req 5.1)
// -------------------------------------------
// We use OpenAI's hosted embeddings endpoint with the `text-embedding-3-small`
// model. It was chosen for a non-coder builder because:
//   - it needs exactly ONE secret (EMBEDDING_API_KEY) — no project id, region,
//     or extra config to get wrong;
//   - it is a plain HTTPS POST, so we call it with `fetch` and add no new
//     dependency to install or keep updated;
//   - `text-embedding-3-small` is the low-cost, low-latency tier — fine for a
//     demo and cheap at real scale.
// The base URL and model are overridable via env (EMBEDDING_API_URL,
// EMBEDDING_MODEL) with sensible defaults, so swapping to a compatible provider
// (or a different model) is a config change, not a code change. See KEYS.md ->
// "EMBEDDING_API_KEY" for click-by-click setup.
//
// RESILIENCE (Req 5.4 / Property 5)
// ---------------------------------
// The embedding is a NICE-TO-HAVE, never a precondition for posting. If the key
// is missing, or the API errors or times out, `generatePostEmbedding` resolves
// to `null` instead of throwing. The caller (post creation) then stores an
// empty embedding and the post is created normally; Discovery falls back to tag
// weights for that post. Nothing in the user's path ever fails because of the
// embedding service.
//
// TESTABILITY
// -----------
// The network call is injected (`EmbeddingDeps.fetchEmbedding`) in the same
// dependency-injection style as lib/createPost.ts and lib/social.ts, so the
// behaviour (input building, fallback, null-on-failure) is testable without a
// live API key or real network.

/** Default hosted endpoint: OpenAI's embeddings API. Overridable via env. */
const DEFAULT_EMBEDDING_API_URL = "https://api.openai.com/v1/embeddings";

/** Default model: OpenAI's low-cost embedding tier. Overridable via env. */
const DEFAULT_EMBEDDING_MODEL = "text-embedding-3-small";

/** How long to wait on the embedding API before giving up and falling back. */
const DEFAULT_TIMEOUT_MS = 8000;

/**
 * Build the single line of text we embed for a post: the caption followed by
 * its tags. This is a pure function so the exact text is predictable and
 * testable. Tags are prefixed with "#" to mirror how they read in a caption and
 * are de-duplicated with the caption's own words only loosely (we keep it
 * simple — the embedder handles redundancy fine).
 *
 * Examples:
 *   buildEmbeddingText("Sunset at the pier", ["beach", "golden"])
 *     -> "Sunset at the pier #beach #golden"
 *   buildEmbeddingText(null, ["coffee"])        -> "#coffee"
 *   buildEmbeddingText("Just vibes", [])         -> "Just vibes"
 *   buildEmbeddingText(null, [])                 -> ""
 */
export function buildEmbeddingText(
  caption: string | null,
  tags: string[],
): string {
  const parts: string[] = [];
  const trimmedCaption = caption?.trim();
  if (trimmedCaption) parts.push(trimmedCaption);
  for (const tag of tags) {
    const clean = tag.trim();
    if (clean) parts.push(`#${clean}`);
  }
  return parts.join(" ");
}

/**
 * The injectable network call: given the text to embed, resolve to its vector.
 * The real implementation (below, `openAiFetchEmbedding`) talks to the provider;
 * tests pass a stub. It may THROW or reject — the orchestrating function catches
 * that and falls back, so implementers don't have to swallow errors themselves.
 */
export type FetchEmbedding = (text: string) => Promise<number[]>;

export interface EmbeddingDeps {
  /** Talks to the embedding provider. Defaults to the OpenAI fetch call. */
  fetchEmbedding?: FetchEmbedding;
  /** Whether an API key is present. Defaults to reading EMBEDDING_API_KEY. */
  isConfigured?: () => boolean;
}

/**
 * True when the embedding API key is set. Mirrors `isCloudinaryConfigured` so
 * the caller can skip the network entirely (and log a clear reason) when the
 * builder hasn't set up the provider yet.
 */
export function isEmbeddingConfigured(): boolean {
  return Boolean(process.env.EMBEDDING_API_KEY);
}

/**
 * Generate an embedding for a post's caption + tags, or return `null` if one
 * cannot be produced right now.
 *
 * This NEVER throws. The three ways it yields `null` (all benign, all logged):
 *   1. There is nothing to embed (empty caption and no tags).
 *   2. The embedding provider isn't configured (no EMBEDDING_API_KEY).
 *   3. The API call failed, timed out, or returned an unusable response.
 *
 * A `null` result means "store an empty embedding and carry on" — the post is
 * still created and Discovery falls back to tag weights (Req 5.4 / Property 5).
 */
export async function generatePostEmbedding(
  caption: string | null,
  tags: string[],
  deps: EmbeddingDeps = {},
): Promise<number[] | null> {
  const text = buildEmbeddingText(caption, tags);

  // 1. Nothing meaningful to embed — a blank post gets no fingerprint.
  if (text.length === 0) return null;

  // 2. Provider not set up yet — skip the network and fall back cleanly.
  const configured = deps.isConfigured ?? isEmbeddingConfigured;
  if (!configured()) {
    console.warn(
      "Embedding API key not set (EMBEDDING_API_KEY); storing post without an " +
        "embedding. Discovery will fall back to tag weights. See KEYS.md.",
    );
    return null;
  }

  // 3. Call the provider; any failure falls back to null rather than throwing.
  const fetchEmbedding = deps.fetchEmbedding ?? openAiFetchEmbedding;
  try {
    const vector = await fetchEmbedding(text);
    if (!Array.isArray(vector) || vector.length === 0) {
      console.error(
        "Embedding API returned an empty/invalid vector; falling back.",
      );
      return null;
    }
    return vector;
  } catch (error) {
    // Never let an embedding failure escape into the user's post-creation path.
    console.error("Embedding generation failed (ignored, falling back):", error);
    return null;
  }
}

/**
 * The real OpenAI-compatible embeddings call. A plain HTTPS POST with the key as
 * a Bearer token; no SDK. Reads the (overridable) URL and model from the
 * environment. Throws on a non-OK response, a timeout, or a malformed body —
 * `generatePostEmbedding` turns any such throw into the tag-weight fallback.
 */
async function openAiFetchEmbedding(text: string): Promise<number[]> {
  const url = process.env.EMBEDDING_API_URL || DEFAULT_EMBEDDING_API_URL;
  const model = process.env.EMBEDDING_MODEL || DEFAULT_EMBEDDING_MODEL;
  const apiKey = process.env.EMBEDDING_API_KEY;

  // Abort the request if the provider is slow, so a hung API can't stall a post.
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ model, input: text }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(
        `Embedding API responded ${response.status} ${response.statusText}: ${detail}`,
      );
    }

    const body = (await response.json()) as {
      data?: Array<{ embedding?: number[] }>;
    };
    const embedding = body.data?.[0]?.embedding;
    if (!Array.isArray(embedding)) {
      throw new Error("Embedding API response had no embedding array");
    }
    return embedding;
  } finally {
    clearTimeout(timeout);
  }
}
