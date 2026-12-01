// Profile page — a user's post grid and follower/following counts (Task 10, Req 7.1).
//
// Route: /u/[id]. A server component that loads one user, their follower and
// following counts (from the Follow table), and their posts newest-first, then
// renders:
//   - a header with the user's avatar, name, and follower/following counts;
//   - a follow / unfollow button when viewing SOMEONE ELSE'S profile (reusing
//     toggleFollowAction from app/social-actions.ts), hidden on your own;
//   - a grid of the user's photos, reusing the retro card/image style;
//   - a friendly empty state when the user has shared no photos yet.
//
// Ordering of the grid is purely by recency (newest first). There is no
// "sponsored"/"promoted"/"paid" construct anywhere here (Property 1 intact) —
// a profile just shows that person's photos.
//
// Resilience: every database read is wrapped so a blank DATABASE_URL (the DB is
// not set up yet) or an unreachable database renders a friendly state instead
// of crashing. A missing user id resolves to a friendly "profile not found"
// rather than an error.

import Link from "next/link";
import type { CSSProperties } from "react";

import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";
import { toggleFollowAction } from "../../social-actions";
import {
  avatarStyle,
  cardSurface,
  defaultAvatar,
  emptyPanel,
  pageContainer,
  palette,
  primaryPill,
} from "../../theme";

// Always render fresh: a newly shared photo (or a follow) should show up on the
// next visit.
export const dynamic = "force-dynamic";

type ProfilePost = {
  id: string;
  imageUrl: string;
  caption: string | null;
  createdAt: Date;
};

type ProfileData = {
  id: string;
  name: string | null;
  image: string | null;
  followerCount: number;
  followingCount: number;
  posts: ProfilePost[];
};

type LoadResult =
  | { state: "ready"; profile: ProfileData }
  | { state: "not-found" }
  | { state: "db-not-ready" };

/**
 * Load one user's profile: their identity, follower/following counts from the
 * Follow table, and their posts newest-first. Never throws — a DB problem
 * resolves to "db-not-ready" and a missing user to "not-found", so the page
 * always degrades to a friendly state.
 */
async function loadProfile(userId: string): Promise<LoadResult> {
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        image: true,
        // follower/following counts come straight from the Follow table:
        //   followers = edges where this user is the `following` side,
        //   following = edges where this user is the `follower` side.
        _count: { select: { followers: true, following: true } },
        posts: {
          orderBy: { createdAt: "desc" }, // recency is the ONLY sort key
          take: 60,
          select: {
            id: true,
            imageUrl: true,
            caption: true,
            createdAt: true,
          },
        },
      },
    });

    if (!user) return { state: "not-found" };

    return {
      state: "ready",
      profile: {
        id: user.id,
        name: user.name,
        image: user.image,
        followerCount: user._count.followers,
        followingCount: user._count.following,
        posts: user.posts,
      },
    };
  } catch (err) {
    console.error("Profile query failed (showing fallback state):", err);
    return { state: "db-not-ready" };
  }
}

/** Does the viewer currently follow this profile? Best-effort; false on error. */
async function viewerFollows(
  viewerId: string,
  profileId: string,
): Promise<boolean> {
  try {
    const count = await prisma.follow.count({
      where: { followerId: viewerId, followingId: profileId },
    });
    return count > 0;
  } catch {
    return false;
  }
}

export default async function ProfilePage({
  params,
}: {
  // Next.js 15: params is async.
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const viewer = await getCurrentUser();
  const result = await loadProfile(id);

  return (
    <main style={pageContainer(960)}>
      <p style={styles.navRow}>
        <Link href="/" style={styles.navLink}>
          ← Back to the feed
        </Link>
      </p>

      {result.state === "db-not-ready" && <DbNotReady />}
      {result.state === "not-found" && <NotFound />}
      {result.state === "ready" && (
        <ProfileView
          profile={result.profile}
          viewerId={viewer?.id ?? null}
          isFollowing={
            viewer?.id && viewer.id !== result.profile.id
              ? await viewerFollows(viewer.id, result.profile.id)
              : false
          }
        />
      )}
    </main>
  );
}

/** The loaded profile: header (identity + counts + follow), then the grid. */
function ProfileView({
  profile,
  viewerId,
  isFollowing,
}: {
  profile: ProfileData;
  viewerId: string | null;
  isFollowing: boolean;
}) {
  const name = profile.name ?? "Someone";
  const isOwnProfile = viewerId != null && viewerId === profile.id;
  const canFollow = viewerId != null && !isOwnProfile;

  return (
    <>
      <header style={styles.profileHeader}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={profile.image ?? defaultAvatar(name, 96)}
          alt=""
          style={avatarStyle(96)}
        />
        <div style={styles.identity}>
          <h1 style={styles.name}>
            {name}
            {isOwnProfile && <span style={styles.youTag}>You</span>}
          </h1>
          <div style={styles.counts}>
            <span>
              <strong style={styles.countNumber}>{profile.posts.length}</strong>{" "}
              {profile.posts.length === 1 ? "photo" : "photos"}
            </span>
            <span>
              <strong style={styles.countNumber}>{profile.followerCount}</strong>{" "}
              {profile.followerCount === 1 ? "follower" : "followers"}
            </span>
            <span>
              <strong style={styles.countNumber}>
                {profile.followingCount}
              </strong>{" "}
              following
            </span>
          </div>

          {canFollow && (
            <form action={toggleFollowAction} style={styles.followForm}>
              <input type="hidden" name="targetUserId" value={profile.id} />
              <button
                type="submit"
                style={isFollowing ? styles.followingBtn : styles.followBtn}
                title={isFollowing ? `Unfollow ${name}` : `Follow ${name}`}
              >
                {isFollowing ? "Following" : "Follow"}
              </button>
            </form>
          )}
        </div>
      </header>

      <hr style={styles.rule} />

      {profile.posts.length > 0 ? (
        <div style={styles.grid}>
          {profile.posts.map((post) => (
            <figure key={post.id} style={styles.cell}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={post.imageUrl}
                alt={post.caption ?? `A photo shared by ${name}`}
                style={styles.cellPhoto}
                loading="lazy"
              />
              {post.caption && (
                <figcaption style={styles.cellCaption}>
                  {post.caption}
                </figcaption>
              )}
            </figure>
          ))}
        </div>
      ) : (
        <EmptyGrid name={name} isOwnProfile={isOwnProfile} />
      )}
    </>
  );
}

/** Friendly "no photos yet" state for a profile with an empty grid. */
function EmptyGrid({
  name,
  isOwnProfile,
}: {
  name: string;
  isOwnProfile: boolean;
}) {
  return (
    <div style={emptyPanel}>
      <div style={styles.emptyIcon} aria-hidden>
        📷
      </div>
      {isOwnProfile ? (
        <>
          <h2 style={styles.emptyTitle}>You haven&rsquo;t shared a photo yet</h2>
          <p style={styles.emptyText}>
            Your photos will gather here. Share your first one to start your
            grid.
          </p>
          <p style={{ margin: "1rem 0 0" }}>
            <Link href="/upload" style={primaryPill}>
              + Share a photo
            </Link>
          </p>
        </>
      ) : (
        <>
          <h2 style={styles.emptyTitle}>No photos yet</h2>
          <p style={styles.emptyText}>
            {name} hasn&rsquo;t shared any photos yet. Check back soon.
          </p>
        </>
      )}
    </div>
  );
}

/** Friendly state when the profile id doesn't match any user. */
function NotFound() {
  return (
    <div style={emptyPanel}>
      <div style={styles.emptyIcon} aria-hidden>
        🧐
      </div>
      <h2 style={styles.emptyTitle}>Profile not found</h2>
      <p style={styles.emptyText}>
        We couldn&rsquo;t find that person. They may have never signed in, or the
        link is out of date.
      </p>
      <p style={{ margin: "1rem 0 0" }}>
        <Link href="/" style={primaryPill}>
          Back to the feed
        </Link>
      </p>
    </div>
  );
}

/** Friendly state when the database isn't connected yet. */
function DbNotReady() {
  return (
    <div style={emptyPanel}>
      <div style={styles.emptyIcon} aria-hidden>
        🖼️
      </div>
      <h2 style={styles.emptyTitle}>Profiles are almost ready</h2>
      <p style={styles.emptyText}>
        Profiles appear once the database is connected. Add your{" "}
        <code>DATABASE_URL</code> to <code>.env.local</code> (see KEYS.md),
        restart the app, then share and follow.
      </p>
    </div>
  );
}

const styles: Record<string, CSSProperties> = {
  navRow: {
    margin: "0 0 1.25rem",
  },
  navLink: {
    color: palette.accent,
    fontWeight: 600,
    textDecoration: "none",
    fontSize: "0.9rem",
  },
  profileHeader: {
    display: "flex",
    alignItems: "center",
    gap: "1.5rem",
    flexWrap: "wrap",
  },
  identity: {
    minWidth: 0,
  },
  name: {
    display: "flex",
    alignItems: "center",
    gap: "0.6rem",
    fontSize: "1.8rem",
    margin: "0 0 0.4rem",
    color: palette.ink,
    letterSpacing: "-0.01em",
  },
  youTag: {
    fontSize: "0.7rem",
    fontWeight: 700,
    textTransform: "uppercase",
    letterSpacing: "0.04em",
    color: palette.accent,
    background: "#f6efe3",
    border: `1px solid ${palette.border}`,
    borderRadius: 999,
    padding: "0.1rem 0.5rem",
  },
  counts: {
    display: "flex",
    flexWrap: "wrap",
    gap: "1.25rem",
    color: palette.muted,
    fontSize: "0.95rem",
  },
  countNumber: {
    color: palette.ink,
  },
  followForm: {
    margin: "0.9rem 0 0",
  },
  followBtn: {
    border: `1px solid ${palette.accent}`,
    background: palette.accent,
    color: "#fff",
    borderRadius: 999,
    padding: "0.4rem 1.1rem",
    fontSize: "0.9rem",
    fontWeight: 700,
    cursor: "pointer",
  },
  followingBtn: {
    border: "1px solid #c9b48f",
    background: palette.surface,
    color: palette.accent,
    borderRadius: 999,
    padding: "0.4rem 1.1rem",
    fontSize: "0.9rem",
    fontWeight: 700,
    cursor: "pointer",
  },
  rule: {
    margin: "1.75rem 0",
    border: "none",
    borderTop: `1px solid ${palette.border}`,
  },
  grid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))",
    gap: "1rem",
  },
  cell: {
    ...cardSurface,
    margin: 0,
  },
  cellPhoto: {
    display: "block",
    width: "100%",
    aspectRatio: "1 / 1",
    objectFit: "cover",
    background: palette.placeholder,
  },
  cellCaption: {
    padding: "0.5rem 0.65rem 0.6rem",
    color: palette.text,
    fontSize: "0.85rem",
    lineHeight: 1.4,
    overflow: "hidden",
    display: "-webkit-box",
    WebkitLineClamp: 2,
    WebkitBoxOrient: "vertical",
  },
  emptyIcon: {
    fontSize: "2.5rem",
    lineHeight: 1,
  },
  emptyTitle: {
    fontSize: "1.3rem",
    margin: "0.75rem 0 0.4rem",
    color: palette.ink,
  },
  emptyText: {
    margin: "0 auto",
    maxWidth: 420,
    color: palette.muted,
  },
};
