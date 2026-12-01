// Home = the chronological feed (Task 5, Req 3.1 & 3.2) plus the "people you
// follow" filter and light-social layer (Task 6.1, Req 3.3 / 4.1 / 4.2 / 4.3).
//
// This is the landing experience: a clean, newest-first stream of photos with
// each post's image, author, caption, timestamp — and now likes, comments, and
// a follow button. It is a server component, so everything is fetched on the
// server and the page arrives ready to read.
//
// Ordering is PURELY by recency — `orderBy: { createdAt: "desc" }`. There is no
// field, parameter, or branch anywhere in this path that could order or include
// a post because someone paid for it. The feed has no ads and no paid placement
// (Req 3.2 / Property 1): the only sort key is time. The "following" filter only
// NARROWS which posts appear (to authors the viewer follows); it never reorders
// them, so the chronological, ad-free invariant is preserved.
//
// Resilience: the whole query is wrapped so that a blank DATABASE_URL (the DB
// isn't set up yet) or an empty database renders a friendly empty state instead
// of crashing. A non-coder can open the app before wiring Postgres and still
// see a welcoming page.

import Link from "next/link";

import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";
import { orderPostsForFeed } from "@/lib/feedOrder";
import FeedPost, { type FeedPost as FeedPostData } from "./feed-post";

// Always render fresh: a newly shared photo (or like/comment/follow) should
// appear on the next visit.
export const dynamic = "force-dynamic";

/** The two feed views. "everyone" is the default chronological stream. */
type FeedFilter = "everyone" | "following";

/**
 * Load the newest posts, newest-first, with everything the card needs: author
 * (and their follower count), like count, comments with authors, and — for the
 * signed-in viewer — whether they liked each post and follow each author.
 *
 * When `filter` is "following", the result is RESTRICTED to posts whose author
 * the viewer currently follows (Req 3.3). Everything else is identical, so the
 * one loader serves both views. Ordering is recency only, in both cases.
 *
 * Returns an empty list (never throws) when the database isn't configured or is
 * unreachable, so the page degrades to its empty state.
 */
async function loadFeed(
  filter: FeedFilter,
  viewerId: string | null,
): Promise<{ posts: FeedPostData[]; dbReady: boolean }> {
  try {
    // For the "following" view we need the set of authors the viewer follows.
    // A signed-out viewer has no follow graph, so "following" is empty for them.
    let authorFilter: { authorId: { in: string[] } } | undefined;
    if (filter === "following") {
      if (!viewerId) {
        return { posts: [], dbReady: true };
      }
      const edges = await prisma.follow.findMany({
        where: { followerId: viewerId },
        select: { followingId: true },
      });
      const followedIds = edges.map((e) => e.followingId);
      if (followedIds.length === 0) {
        // Signed in but not following anyone yet → an explicit empty result.
        return { posts: [], dbReady: true };
      }
      authorFilter = { authorId: { in: followedIds } };
    }

    const rows = await prisma.post.findMany({
      where: authorFilter, // undefined for "everyone" → all posts
      orderBy: { createdAt: "desc" }, // recency is the ONLY sort key
      take: 50,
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
        // Only the viewer's OWN like, to compute likedByMe cheaply.
        likes: viewerId
          ? { where: { userId: viewerId }, select: { id: true } }
          : false,
      },
    });

    // For follow state, fetch the viewer's follows among the authors on screen.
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

    // Recency is the ONLY ordering. The query already sorts newest-first; we
    // route the result through the pure `orderPostsForFeed` so the sort rule
    // lives in one tested place (Req 3.2 / Property 1) — no field other than
    // `createdAt` can influence the order.
    const orderedRows = orderPostsForFeed(rows);

    const posts: FeedPostData[] = orderedRows.map((r) => ({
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

    return { posts, dbReady: true };
  } catch (err) {
    // No DATABASE_URL yet, or the DB is unreachable. Don't crash the landing
    // page — fall back to the empty/not-ready state.
    console.error("Feed query failed (showing empty state):", err);
    return { posts: [], dbReady: false };
  }
}

export default async function Home({
  searchParams,
}: {
  // Next.js 15: searchParams is async.
  searchParams: Promise<{ filter?: string }>;
}) {
  const appName = process.env.APP_NAME ?? "Veo";
  const { filter: filterParam } = await searchParams;
  const filter: FeedFilter = filterParam === "following" ? "following" : "everyone";

  const user = await getCurrentUser();
  const { posts, dbReady } = await loadFeed(filter, user?.id ?? null);

  return (
    <main style={styles.main}>
      {/* Intro + call to action */}
      <section style={styles.intro}>
        <h1 style={styles.title}>{appName}</h1>
        <p style={styles.tagline}>
          Photo sharing the way it used to be — newest first, no ads, ever.
        </p>
        <p style={styles.ctaRow}>
          <Link href="/upload" style={styles.shareLink}>
            + Share a photo
          </Link>
          {!user && (
            <span style={styles.ctaHint}>
              {" "}
              Use <em>Sign in with Google</em> in the header to post and connect.
            </span>
          )}
        </p>
      </section>

      {/* Feed view toggle: Everyone (default) vs People you follow (Req 3.3) */}
      <nav style={styles.tabs} aria-label="Feed filter">
        <Link
          href="/"
          style={filter === "everyone" ? styles.tabActive : styles.tab}
          aria-current={filter === "everyone" ? "page" : undefined}
        >
          Everyone
        </Link>
        <Link
          href="/?filter=following"
          style={filter === "following" ? styles.tabActive : styles.tab}
          aria-current={filter === "following" ? "page" : undefined}
        >
          People you follow
        </Link>
      </nav>

      <hr style={styles.rule} />

      {/* The feed itself, or a friendly empty state */}
      {posts.length > 0 ? (
        <div style={styles.feed}>
          {posts.map((post) => (
            <FeedPost key={post.id} post={post} viewerId={user?.id ?? null} />
          ))}
        </div>
      ) : (
        <EmptyState
          dbReady={dbReady}
          signedIn={Boolean(user)}
          filter={filter}
        />
      )}
    </main>
  );
}

/**
 * The friendly "nothing here yet" panel. It gives a clear, encouraging next step
 * whether the database has no posts, hasn't been connected, or — in the
 * "people you follow" view — the viewer simply hasn't followed anyone yet.
 */
function EmptyState({
  dbReady,
  signedIn,
  filter,
}: {
  dbReady: boolean;
  signedIn: boolean;
  filter: FeedFilter;
}) {
  // The "following" view has its own, more specific empty states.
  if (dbReady && filter === "following") {
    return (
      <div style={styles.empty}>
        <div style={styles.emptyIcon} aria-hidden>
          🫂
        </div>
        {signedIn ? (
          <>
            <h2 style={styles.emptyTitle}>No posts from people you follow yet</h2>
            <p style={styles.emptyText}>
              Follow someone from the <strong>Everyone</strong> feed and their
              photos will gather here.
            </p>
            <p style={{ margin: "1rem 0 0" }}>
              <Link href="/" style={styles.shareLink}>
                Browse everyone
              </Link>
            </p>
          </>
        ) : (
          <>
            <h2 style={styles.emptyTitle}>Sign in to follow people</h2>
            <p style={styles.emptyText}>
              Once you sign in and follow a few people, their newest photos show
              up here.
            </p>
            <p style={{ margin: "1rem 0 0" }}>
              <Link href="/" style={styles.shareLink}>
                Browse everyone
              </Link>
            </p>
          </>
        )}
      </div>
    );
  }

  return (
    <div style={styles.empty}>
      <div style={styles.emptyIcon} aria-hidden>
        📷
      </div>

      {!dbReady ? (
        <>
          <h2 style={styles.emptyTitle}>The feed is almost ready</h2>
          <p style={styles.emptyText}>
            Photos will appear here once the database is connected. Add your{" "}
            <code>DATABASE_URL</code> to <code>.env.local</code> (see KEYS.md),
            restart the app, and share your first photo.
          </p>
        </>
      ) : (
        <>
          <h2 style={styles.emptyTitle}>No photos yet</h2>
          <p style={styles.emptyText}>
            This is where the newest photos will show up. Be the first to share
            one and start the feed.
          </p>
        </>
      )}

      <p style={{ margin: "1rem 0 0" }}>
        <Link href="/upload" style={styles.shareLink}>
          + Share the first photo
        </Link>
      </p>
      {!signedIn && (
        <p style={styles.emptyHint}>
          You&rsquo;ll be asked to sign in with Google first.
        </p>
      )}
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
    fontSize: "2.5rem",
    margin: "0 0 0.25rem",
    color: "#3a2f1c",
    letterSpacing: "-0.02em",
  },
  tagline: {
    margin: "0 0 1.25rem",
    color: "#7a6c52",
  },
  ctaRow: {
    margin: 0,
  },
  shareLink: {
    display: "inline-block",
    fontWeight: 700,
    padding: "0.55rem 1.2rem",
    borderRadius: 999,
    background: "#8a5a2b",
    color: "#fff",
    textDecoration: "none",
  },
  ctaHint: {
    display: "block",
    marginTop: "0.6rem",
    fontSize: "0.9rem",
    color: "#9a8c66",
  },
  tabs: {
    display: "flex",
    justifyContent: "center",
    gap: "0.5rem",
    marginTop: "1.5rem",
  },
  tab: {
    padding: "0.4rem 1rem",
    borderRadius: 999,
    border: "1px solid #ece6da",
    background: "#fff",
    color: "#7a6c52",
    textDecoration: "none",
    fontSize: "0.9rem",
    fontWeight: 600,
  },
  tabActive: {
    padding: "0.4rem 1rem",
    borderRadius: 999,
    border: "1px solid #8a5a2b",
    background: "#8a5a2b",
    color: "#fff",
    textDecoration: "none",
    fontSize: "0.9rem",
    fontWeight: 700,
  },
  rule: {
    margin: "1.5rem 0 1.75rem",
    border: "none",
    borderTop: "1px solid #ece6da",
  },
  feed: {
    display: "flex",
    flexDirection: "column",
    gap: "1.5rem",
  },
  empty: {
    textAlign: "center",
    padding: "2.5rem 1.5rem",
    background: "#fff",
    border: "1px solid #ece6da",
    borderRadius: 12,
    color: "#5a4c33",
  },
  emptyIcon: {
    fontSize: "2.5rem",
    lineHeight: 1,
  },
  emptyTitle: {
    fontSize: "1.3rem",
    margin: "0.75rem 0 0.4rem",
    color: "#3a2f1c",
  },
  emptyText: {
    margin: "0 auto",
    maxWidth: 420,
    color: "#7a6c52",
  },
  emptyHint: {
    marginTop: "0.6rem",
    fontSize: "0.85rem",
    color: "#9a8c66",
  },
};
