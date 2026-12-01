// Search over tags + captions (Task 12.1, Req 8.2).
//
// A signed-in or signed-out visitor types a term in the search box (submitted
// as `?q=...`). We return matching PUBLIC posts — caption contains the term
// (case-insensitive) OR tags match it — newest-first, rendered with the same
// retro feed card as the home feed. There are three states:
//
//   - INITIAL  : no `?q=` yet. A friendly prompt, no query issued.
//   - RESULTS  : a non-empty query with matches. The matching posts as cards.
//   - NO MATCH : a non-empty query with no matches. A friendly "no results".
//
// FEEDING THE TASTE PROFILE (Req 8.2)
// -----------------------------------
// Every non-empty search by a SIGNED-IN user is folded into that user's taste
// profile by calling the EXISTING taste-update path — `recordSearchTaste` in
// app/social-actions.ts, which wraps lib/taste.ts's `recordSearchInteraction`
// with the real Prisma store + embedding generator. We do NOT reimplement any
// taste logic here. That wrapper is best-effort (it try/catches internally), so
// a taste failure can never fail the search; we still guard with our own catch.
// Signed-out visitors can search freely — we simply skip the taste update.
//
// NO PAID PLACEMENT (Property 1 / Req 3.2): results are ordered by `createdAt`
// (newest first) and nothing else, routed through the same pure
// `orderPostsForFeed` the home feed uses. The search `where` clause only NARROWS
// which posts match; it never reorders them. There is no sponsored/promoted/ad
// construct anywhere in this path.
//
// RESILIENCE: the whole load is wrapped so a blank DATABASE_URL (DB not set up
// yet) or an unreachable database renders a friendly state instead of crashing
// (graceful degradation). The embedding API being down only affects the taste
// side, which already falls back to tag weights and never fails the search.

import Link from "next/link";

import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";
import { orderPostsForFeed } from "@/lib/feedOrder";
import { normalizeSearchQuery, buildSearchWhere } from "@/lib/search";
import { recordSearchTaste } from "../social-actions";
import FeedPost, { type FeedPost as FeedPostData } from "../feed-post";

// Always render fresh: new posts (and a just-updated taste) should reflect on
// the next search.
export const dynamic = "force-dynamic";

/** How many matching posts we show. */
const SEARCH_LIMIT = 50;

type LoadResult =
  | { state: "results"; posts: FeedPostData[] }
  | { state: "no-match" }
  | { state: "db-not-ready" };

/**
 * Load the posts matching `normalized`, newest-first, with everything the feed
 * card needs (author + follower count, like count, comments, and the viewer's
 * like/follow state). Mirrors the home feed's loader but adds the search filter.
 * Never throws: a DB problem resolves to "db-not-ready".
 */
async function loadSearch(
  normalized: string,
  viewerId: string | null,
): Promise<LoadResult> {
  const where = buildSearchWhere(normalized);
  if (!where) return { state: "no-match" }; // defensive; caller guards blanks

  try {
    const rows = await prisma.post.findMany({
      where,
      orderBy: { createdAt: "desc" }, // recency is the ONLY sort key
      take: SEARCH_LIMIT,
      select: {
        id: true,
        imageUrl: true,
        caption: true,
        createdAt: true,
        author: {
          select: {
            id: true,
            name: true,
            image: true,
            _count: { select: { followers: true } },
          },
        },
        _count: { select: { likes: true } },
        comments: {
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            body: true,
            createdAt: true,
            user: { select: { name: true, image: true } },
          },
        },
        likes: viewerId
          ? { where: { userId: viewerId }, select: { id: true } }
          : false,
      },
    });

    if (rows.length === 0) return { state: "no-match" };

    // Follow state for the authors on screen (same approach as the home feed).
    let followedAuthorIds = new Set<string>();
    if (viewerId) {
      const authorIds = Array.from(new Set(rows.map((r) => r.author.id)));
      if (authorIds.length > 0) {
        const edges = await prisma.follow.findMany({
          where: { followerId: viewerId, followingId: { in: authorIds } },
          select: { followingId: true },
        });
        followedAuthorIds = new Set(edges.map((e) => e.followingId));
      }
    }

    // Recency is the ONLY ordering — route through the shared pure sorter so the
    // no-paid-placement invariant holds here exactly as on the home feed.
    const ordered = orderPostsForFeed(rows);

    const posts: FeedPostData[] = ordered.map((r) => ({
      id: r.id,
      imageUrl: r.imageUrl,
      caption: r.caption,
      createdAt: r.createdAt,
      author: {
        id: r.author.id,
        name: r.author.name,
        image: r.author.image,
        followerCount: r.author._count.followers,
      },
      likeCount: r._count.likes,
      comments: r.comments.map((c) => ({
        id: c.id,
        body: c.body,
        createdAt: c.createdAt,
        author: { name: c.user.name, image: c.user.image },
      })),
      likedByMe: Array.isArray(r.likes) ? r.likes.length > 0 : false,
      followedByMe: followedAuthorIds.has(r.author.id),
    }));

    return { state: "results", posts };
  } catch (err) {
    console.error("Search query failed (showing fallback state):", err);
    return { state: "db-not-ready" };
  }
}

export default async function SearchPage({
  searchParams,
}: {
  // Next.js 15: searchParams is async.
  searchParams: Promise<{ q?: string }>;
}) {
  const { q: rawQ } = await searchParams;
  const normalized = normalizeSearchQuery(rawQ ?? "");

  const user = await getCurrentUser();
  const viewerId = user?.id ?? null;

  // Feed the search into the signed-in user's taste profile via the EXISTING
  // reusable path. Only for signed-in users and only for non-empty queries.
  // Best-effort: recordSearchTaste already try/catches so taste never fails the
  // search; we guard again so an unexpected throw here can't break the page.
  if (viewerId && normalized) {
    try {
      await recordSearchTaste(normalized);
    } catch (err) {
      console.error("recordSearchTaste from /search failed (ignored):", err);
    }
  }

  // Initial state: nothing searched yet.
  const result = normalized ? await loadSearch(normalized, viewerId) : null;

  return (
    <main style={styles.main}>
      <section style={styles.intro}>
        <h1 style={styles.title}>Search</h1>
        <p style={styles.tagline}>
          Find photos by caption or tag — ordered newest first, never by who
          paid.
        </p>

        {/* A plain GET form: submitting sets ?q=... and re-renders this page.
            No client JavaScript needed. */}
        <form action="/search" method="get" style={styles.form} role="search">
          <input
            type="search"
            name="q"
            defaultValue={normalized}
            placeholder="Try a tag or a word from a caption…"
            aria-label="Search photos"
            autoFocus
            style={styles.input}
          />
          <button type="submit" style={styles.submit}>
            Search
          </button>
        </form>

        <p style={styles.navRow}>
          <Link href="/" style={styles.navLink}>
            ← Back to the feed
          </Link>
        </p>
      </section>

      <hr style={styles.rule} />

      {!normalized ? (
        <InitialState signedIn={Boolean(user)} />
      ) : result?.state === "db-not-ready" ? (
        <DbNotReadyState />
      ) : result?.state === "no-match" ? (
        <NoMatchState query={normalized} />
      ) : (
        <>
          <p style={styles.resultsCount}>
            {result!.posts.length}{" "}
            {result!.posts.length === 1 ? "result" : "results"} for{" "}
            <strong>{normalized}</strong>
          </p>
          <div style={styles.feed}>
            {result!.posts.map((post) => (
              <FeedPost key={post.id} post={post} viewerId={viewerId} />
            ))}
          </div>
        </>
      )}
    </main>
  );
}

/** Before any search: a gentle prompt. */
function InitialState({ signedIn }: { signedIn: boolean }) {
  return (
    <div style={styles.panel}>
      <div style={styles.panelIcon} aria-hidden>
        🔍
      </div>
      <h2 style={styles.panelTitle}>Search for a photo</h2>
      <p style={styles.panelText}>
        Type a tag (like <code>sunset</code>) or a word from a caption and press
        Search. Results are the newest matching photos — no ads, ever.
      </p>
      {signedIn && (
        <p style={styles.panelHint}>
          What you search also helps shape your{" "}
          <Link href="/discover" style={styles.inlineLink}>
            Discover
          </Link>{" "}
          grid.
        </p>
      )}
    </div>
  );
}

/** A non-empty search with no matches. */
function NoMatchState({ query }: { query: string }) {
  return (
    <div style={styles.panel}>
      <div style={styles.panelIcon} aria-hidden>
        🤷
      </div>
      <h2 style={styles.panelTitle}>No results for “{query}”</h2>
      <p style={styles.panelText}>
        Nothing matched that caption or tag yet. Try a different word, or{" "}
        <Link href="/upload" style={styles.inlineLink}>
          share a photo
        </Link>{" "}
        with that tag yourself.
      </p>
    </div>
  );
}

/** DB not connected / unreachable: degrade gracefully. */
function DbNotReadyState() {
  return (
    <div style={styles.panel}>
      <div style={styles.panelIcon} aria-hidden>
        🔌
      </div>
      <h2 style={styles.panelTitle}>Search is almost ready</h2>
      <p style={styles.panelText}>
        Results appear once the database is connected. Add your{" "}
        <code>DATABASE_URL</code> to <code>.env.local</code> (see KEYS.md) and
        restart the app.
      </p>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  main: {
    fontFamily: "system-ui, sans-serif",
    maxWidth: 640,
    margin: "0 auto",
    padding: "2.5rem 1.5rem 4rem",
    lineHeight: 1.6,
  },
  intro: {
    textAlign: "center",
  },
  title: {
    fontSize: "2.25rem",
    margin: "0 0 0.25rem",
    color: "#3a2f1c",
    letterSpacing: "-0.02em",
  },
  tagline: {
    margin: "0 auto 1.25rem",
    maxWidth: 520,
    color: "#7a6c52",
  },
  form: {
    display: "flex",
    gap: "0.5rem",
    justifyContent: "center",
    maxWidth: 520,
    margin: "0 auto",
  },
  input: {
    flex: 1,
    border: "1px solid #ece6da",
    borderRadius: 999,
    padding: "0.55rem 1rem",
    fontSize: "1rem",
    fontFamily: "inherit",
    background: "#fff",
    color: "#2b2318",
  },
  submit: {
    border: "none",
    background: "#8a5a2b",
    color: "#fff",
    borderRadius: 999,
    padding: "0.55rem 1.2rem",
    fontSize: "0.95rem",
    fontWeight: 700,
    cursor: "pointer",
  },
  navRow: {
    margin: "1rem 0 0",
  },
  navLink: {
    color: "#8a5a2b",
    fontWeight: 600,
    textDecoration: "none",
    fontSize: "0.9rem",
  },
  rule: {
    margin: "1.5rem 0 1.75rem",
    border: "none",
    borderTop: "1px solid #ece6da",
  },
  resultsCount: {
    margin: "0 0 1.25rem",
    color: "#7a6c52",
    fontSize: "0.9rem",
    textAlign: "center",
  },
  feed: {
    display: "flex",
    flexDirection: "column",
    gap: "1.5rem",
  },
  panel: {
    textAlign: "center",
    padding: "2.5rem 1.5rem",
    background: "#fff",
    border: "1px solid #ece6da",
    borderRadius: 12,
    color: "#5a4c33",
    maxWidth: 520,
    margin: "0 auto",
  },
  panelIcon: {
    fontSize: "2.5rem",
    lineHeight: 1,
  },
  panelTitle: {
    fontSize: "1.3rem",
    margin: "0.75rem 0 0.4rem",
    color: "#3a2f1c",
  },
  panelText: {
    margin: "0 auto",
    maxWidth: 420,
    color: "#7a6c52",
  },
  panelHint: {
    marginTop: "0.75rem",
    fontSize: "0.85rem",
    color: "#9a8c66",
  },
  inlineLink: {
    color: "#8a5a2b",
    fontWeight: 600,
    textDecoration: "none",
  },
};
