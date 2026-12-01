// Discovery — the "museum of your taste" (Task 9.1, Req 6.1 / 6.2 / 6.3).
//
// A Pinterest-style masonry grid of PUBLIC photos, ranked FOR the signed-in
// user by how close each post is to their own taste — never by who paid. The
// ranking itself lives in the pure lib/discovery.ts; this page only (a) loads
// the candidate posts and the viewer's taste, (b) asks lib/discovery.ts for the
// order, and (c) renders the result as a masonry grid of DiscoverCard tiles.
//
// THE THREE RANKING TIERS (all inside rankDiscovery):
//   1. cosine similarity between the viewer's taste vector and each post's
//      embedding (the warm path, Req 6.1);
//   2. tag-weight overlap for cold-start viewers or posts without embeddings
//      (Req 6.2);
//   3. newest-first as a last-resort fallback so a brand-new user still sees a
//      full, fresh grid.
//
// NO PAID PLACEMENT (Req 6.3 / Property 1): the candidate type handed to the
// ranker carries only embedding + tags + createdAt + id. There is no payment,
// sponsorship, or "promoted" field anywhere in this path, so no post can be
// ordered up or included because someone paid. The grid is purely taste-driven.
//
// Sign-in: Discovery is a signed-in experience (your taste needs a "you"). A
// signed-out visitor gets a friendly prompt to sign in rather than an error.
//
// Resilience: the whole load is wrapped so a blank DATABASE_URL (DB not set up
// yet) or an unreachable database renders a friendly state instead of crashing.

import Link from "next/link";

import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";
import { publicTasteFromStored, type TasteState } from "@/lib/taste";
import {
  rankDiscovery,
  explainDiscoveryItem,
  type DiscoveryCandidate,
} from "@/lib/discovery";
import DiscoverCard, { type DiscoverItem } from "./discover-card";

// Always render fresh: newly shared photos and the viewer's latest taste should
// be reflected on the next visit.
export const dynamic = "force-dynamic";

/** How many public posts we consider / show in the grid. */
const DISCOVERY_LIMIT = 60;

type LoadResult =
  | { state: "ready"; items: DiscoverItem[]; coldStart: boolean }
  | { state: "empty" }
  | { state: "db-not-ready" };

/**
 * Load candidate public posts + the viewer's taste, rank them via
 * lib/discovery.ts, and return the ranked items ready to render. Never throws:
 * a DB problem resolves to "db-not-ready" so the page degrades gracefully.
 */
async function loadDiscovery(viewerId: string): Promise<LoadResult> {
  try {
    // The viewer's taste (vector + public tag weights). A missing row is cold
    // start — publicTasteFromStored returns the empty taste for us.
    const tasteRow = await prisma.userTaste.findUnique({
      where: { userId: viewerId },
      select: { vector: true, tagWeights: true, interactionCount: true },
    });
    const taste: TasteState = publicTasteFromStored(tasteRow);

    // Candidate posts. We pull the ranking signals (embedding, tags, createdAt)
    // AND the render fields (image, caption, author) in one query. Recency is
    // the DB-side order only so the recency FALLBACK tier is already newest
    // first; the real ordering is decided by rankDiscovery below.
    const rows = await prisma.post.findMany({
      orderBy: { createdAt: "desc" },
      take: DISCOVERY_LIMIT,
      select: {
        id: true,
        imageUrl: true,
        caption: true,
        tags: true,
        embedding: true,
        createdAt: true,
        author: { select: { id: true, name: true, image: true } },
      },
    });

    if (rows.length === 0) return { state: "empty" };

    // Rank with the pure engine. The candidate shape has NO paid-placement
    // field — ordering can only come from taste/tags/recency (Property 1).
    const candidates: DiscoveryCandidate[] = rows.map((r) => ({
      id: r.id,
      embedding: r.embedding,
      tags: r.tags,
      createdAt: r.createdAt,
    }));
    const ranked = rankDiscovery(taste, candidates);

    // Join the ranked order back onto the full post data for rendering, and
    // attach each item's plain-language "Why this?" reason (Task 9.2, Req 6.4).
    // The reason is derived ONLY from the viewer's own taste/tiers — never any
    // payment signal (there is none) — via the pure explainDiscoveryItem.
    const byId = new Map(rows.map((r) => [r.id, r]));
    const items: DiscoverItem[] = ranked.flatMap((rk) => {
      const r = byId.get(rk.id);
      if (!r) return [];
      const explanation = explainDiscoveryItem(rk, taste);
      return [
        {
          id: r.id,
          imageUrl: r.imageUrl,
          caption: r.caption,
          author: { id: r.author.id, name: r.author.name, image: r.author.image },
          reason: explanation.reason,
          noAdsReason: explanation.noAdsReason,
        },
      ];
    });

    // Cold start = the viewer has no usable taste vector yet. Shown as a gentle
    // note; the grid is still full (tag-weight / recency tiers, Req 6.2).
    const coldStart = taste.vector.length === 0;

    return { state: "ready", items, coldStart };
  } catch (err) {
    console.error("Discovery query failed (showing fallback state):", err);
    return { state: "db-not-ready" };
  }
}

export default async function DiscoverPage() {
  const user = await getCurrentUser();

  return (
    <main style={styles.main}>
      <section style={styles.intro}>
        <h1 style={styles.title}>Discover</h1>
        <p style={styles.tagline}>
          A museum of your taste — photos surfaced by what you genuinely like,
          never by who paid. No ads, no sponsored posts, ever.
        </p>
        <p style={styles.navRow}>
          <Link href="/" style={styles.navLink}>
            ← Back to the feed
          </Link>
        </p>
      </section>

      <hr style={styles.rule} />

      {user?.id ? (
        <SignedInDiscovery viewerId={user.id} />
      ) : (
        <SignedOutState />
      )}
    </main>
  );
}

/** The signed-in path: load + rank + render the grid, or a friendly fallback. */
async function SignedInDiscovery({ viewerId }: { viewerId: string }) {
  const result = await loadDiscovery(viewerId);

  if (result.state === "db-not-ready") {
    return (
      <div style={styles.panel}>
        <div style={styles.panelIcon} aria-hidden>
          🖼️
        </div>
        <h2 style={styles.panelTitle}>Discovery is almost ready</h2>
        <p style={styles.panelText}>
          Your taste museum appears once the database is connected. Add your{" "}
          <code>DATABASE_URL</code> to <code>.env.local</code> (see KEYS.md),
          restart the app, then like a few photos.
        </p>
      </div>
    );
  }

  if (result.state === "empty") {
    return (
      <div style={styles.panel}>
        <div style={styles.panelIcon} aria-hidden>
          📷
        </div>
        <h2 style={styles.panelTitle}>Nothing to discover yet</h2>
        <p style={styles.panelText}>
          Once people start sharing photos, your personalized grid shows up
          here.
        </p>
        <p style={{ margin: "1rem 0 0" }}>
          <Link href="/upload" style={styles.ctaLink}>
            + Share the first photo
          </Link>
        </p>
      </div>
    );
  }

  return (
    <>
      {result.coldStart && (
        <p style={styles.coldStartNote}>
          You&rsquo;re just getting started — like and search a few photos and
          this grid will reshape around your taste. For now it&rsquo;s ordered
          by the tags and photos most likely to interest you.
        </p>
      )}
      {/* CSS multi-column masonry: tiles flow top-to-bottom, column-to-column,
          with each DiscoverCard using break-inside: avoid so it stays whole. */}
      <div style={styles.masonry}>
        {result.items.map((item) => (
          <DiscoverCard key={item.id} item={item} />
        ))}
      </div>
    </>
  );
}

/** Signed-out: Discovery is personal, so invite the visitor to sign in. */
function SignedOutState() {
  return (
    <div style={styles.panel}>
      <div style={styles.panelIcon} aria-hidden>
        ✨
      </div>
      <h2 style={styles.panelTitle}>Sign in to see your taste museum</h2>
      <p style={styles.panelText}>
        Discovery is built from <em>your</em> likes and searches. Sign in with
        Google (top right), like a few photos, and your personalized grid
        appears here — ranked by what interests you, never by who paid.
      </p>
      <p style={{ margin: "1rem 0 0" }}>
        <Link href="/" style={styles.ctaLink}>
          Browse the feed
        </Link>
      </p>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  main: {
    fontFamily: "system-ui, sans-serif",
    maxWidth: 1040,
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
    margin: "0 auto 0.75rem",
    maxWidth: 560,
    color: "#7a6c52",
  },
  navRow: {
    margin: 0,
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
  coldStartNote: {
    margin: "0 auto 1.5rem",
    maxWidth: 620,
    padding: "0.75rem 1rem",
    background: "#fff",
    border: "1px solid #ece6da",
    borderRadius: 12,
    color: "#7a6c52",
    fontSize: "0.9rem",
    textAlign: "center",
  },
  // The masonry: CSS columns give a Pinterest-style staggered layout with no
  // JavaScript. Column count scales down on narrow screens via the count only;
  // each tile declares break-inside: avoid (in DiscoverCard) to stay whole.
  masonry: {
    columnWidth: "240px",
    columnGap: "1rem",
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
  ctaLink: {
    display: "inline-block",
    fontWeight: 700,
    padding: "0.55rem 1.2rem",
    borderRadius: 999,
    background: "#8a5a2b",
    color: "#fff",
    textDecoration: "none",
  },
};
