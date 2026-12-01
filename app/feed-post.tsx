// A single feed post card (Req 3.1, plus the light-social layer from Task 6.1).
//
// Renders one post: the (already filtered) image, the author's avatar + name,
// the caption, and a human-friendly timestamp — and now the social layer:
//   - a like button showing the persisted like count (Req 4.1),
//   - a comments list with each comment's author, and a comment box (Req 4.2),
//   - a follow / unfollow button for the author showing their follower
//     count (Req 4.3).
//
// This stays a presentational SERVER component: it receives a fully-loaded post
// (including whether the current viewer has liked it / follows the author) and
// draws it. Every action is a plain <form> posting to a Server Action in
// app/social-actions.ts, so there is no client-side JavaScript here and the
// buttons work as ordinary form submits.
//
// There is deliberately NO notion of "sponsored", "promoted", "ad", or paid
// placement anywhere (Req 3.2 / Property 1); a post is just a post. The social
// actions change counts, never ordering.

import Link from "next/link";

import { timeAgo, fullTimestamp } from "@/lib/format-time";
import {
  addCommentAction,
  toggleFollowAction,
  toggleLikeAction,
} from "./social-actions";

export type FeedComment = {
  id: string;
  body: string;
  createdAt: Date;
  author: {
    name: string | null;
    image: string | null;
  };
};

export type FeedPost = {
  id: string;
  imageUrl: string;
  caption: string | null;
  createdAt: Date;
  author: {
    id: string;
    name: string | null;
    image: string | null;
    followerCount: number;
  };
  likeCount: number;
  comments: FeedComment[];
  // Viewer-relative state, computed per request for the signed-in user.
  likedByMe: boolean;
  followedByMe: boolean;
};

export default function FeedPost({
  post,
  viewerId,
}: {
  post: FeedPost;
  /** The signed-in user's id, or null when signed out. Gates the actions. */
  viewerId: string | null;
}) {
  const authorName = post.author.name ?? "Someone";
  const signedIn = Boolean(viewerId);
  const isOwnPost = viewerId != null && viewerId === post.author.id;

  return (
    <article style={styles.card}>
      {/* Author row — avatar + name link to the author's profile (Req 7.1). */}
      <header style={styles.header}>
        <Link href={`/u/${post.author.id}`} style={styles.authorLink}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={post.author.image ?? defaultAvatar(authorName)}
            alt=""
            width={36}
            height={36}
            style={styles.avatar}
          />
          <span style={styles.authorName}>{authorName}</span>
        </Link>

        {/* Follow / unfollow — not shown on your own posts. Requires sign-in. */}
        {signedIn && !isOwnPost && (
          <form action={toggleFollowAction} style={styles.inlineForm}>
            <input type="hidden" name="targetUserId" value={post.author.id} />
            <button
              type="submit"
              style={post.followedByMe ? styles.followingBtn : styles.followBtn}
              title={
                post.followedByMe
                  ? `Unfollow ${authorName}`
                  : `Follow ${authorName}`
              }
            >
              {post.followedByMe ? "Following" : "Follow"}
            </button>
          </form>
        )}

        <time
          dateTime={post.createdAt.toISOString()}
          title={fullTimestamp(post.createdAt)}
          style={styles.time}
        >
          {timeAgo(post.createdAt)}
        </time>
      </header>

      {/* The photo */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={post.imageUrl}
        alt={post.caption ?? `A photo shared by ${authorName}`}
        style={styles.photo}
      />

      {/* Action row: like + the author's follower count */}
      <div style={styles.actions}>
        {signedIn ? (
          <form action={toggleLikeAction} style={styles.inlineForm}>
            <input type="hidden" name="postId" value={post.id} />
            <button
              type="submit"
              style={styles.likeBtn}
              aria-pressed={post.likedByMe}
              title={post.likedByMe ? "Unlike" : "Like"}
            >
              <span aria-hidden>{post.likedByMe ? "♥" : "♡"}</span>
              <span style={styles.likeCount}>{likeLabel(post.likeCount)}</span>
            </button>
          </form>
        ) : (
          <span style={styles.likeStatic} title="Sign in to like">
            <span aria-hidden>♡</span> {likeLabel(post.likeCount)}
          </span>
        )}

        <span style={styles.followerCount}>
          {followerLabel(post.author.followerCount)}
        </span>
      </div>

      {/* Caption */}
      {post.caption && (
        <div style={styles.captionWrap}>
          <span style={styles.captionAuthor}>{authorName}</span>{" "}
          <span style={styles.caption}>{post.caption}</span>
        </div>
      )}

      {/* Comments (Req 4.2): each shown with its author */}
      <section style={styles.commentsWrap}>
        {post.comments.length > 0 ? (
          <ul style={styles.commentList}>
            {post.comments.map((c) => (
              <li key={c.id} style={styles.commentItem}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={c.author.image ?? defaultAvatar(c.author.name ?? "?")}
                  alt=""
                  width={24}
                  height={24}
                  style={styles.commentAvatar}
                />
                <span style={styles.commentBody}>
                  <span style={styles.commentAuthor}>
                    {c.author.name ?? "Someone"}
                  </span>{" "}
                  {c.body}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p style={styles.noComments}>No comments yet.</p>
        )}

        {signedIn ? (
          <form action={addCommentAction} style={styles.commentForm}>
            <input type="hidden" name="postId" value={post.id} />
            <input
              type="text"
              name="body"
              placeholder="Add a comment…"
              maxLength={1000}
              required
              style={styles.commentInput}
              aria-label="Add a comment"
            />
            <button type="submit" style={styles.commentSubmit}>
              Post
            </button>
          </form>
        ) : (
          <p style={styles.commentSignedOut}>Sign in to join the conversation.</p>
        )}
      </section>
    </article>
  );
}

/** "No likes yet" / "1 like" / "N likes". */
function likeLabel(n: number): string {
  if (n === 0) return "Like";
  return `${n} ${n === 1 ? "like" : "likes"}`;
}

/** "no followers yet" / "1 follower" / "N followers". */
function followerLabel(n: number): string {
  if (n === 0) return "no followers yet";
  return `${n} ${n === 1 ? "follower" : "followers"}`;
}

/** A tiny inline SVG avatar fallback with the author's first initial. */
function defaultAvatar(label: string): string {
  const initial = label.trim().charAt(0).toUpperCase() || "?";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" rx="32" fill="#e7dcc7"/><text x="50%" y="54%" font-family="system-ui,sans-serif" font-size="28" fill="#8a5a2b" text-anchor="middle" dominant-baseline="middle">${initial}</text></svg>`;
  return "data:image/svg+xml;utf8," + encodeURIComponent(svg);
}

const styles: Record<string, React.CSSProperties> = {
  card: {
    background: "#fff",
    border: "1px solid #ece6da",
    borderRadius: 12,
    overflow: "hidden",
    boxShadow: "0 1px 2px rgba(80, 60, 30, 0.05)",
  },
  header: {
    display: "flex",
    alignItems: "center",
    gap: "0.6rem",
    padding: "0.75rem 1rem",
  },
  authorLink: {
    display: "inline-flex",
    alignItems: "center",
    gap: "0.6rem",
    textDecoration: "none",
  },
  avatar: {
    borderRadius: "50%",
    display: "block",
    flex: "0 0 auto",
    background: "#e7dcc7",
  },
  authorName: {
    fontWeight: 700,
    color: "#3a2f1c",
  },
  inlineForm: {
    display: "inline",
    margin: 0,
  },
  followBtn: {
    border: "1px solid #8a5a2b",
    background: "#8a5a2b",
    color: "#fff",
    borderRadius: 999,
    padding: "0.2rem 0.75rem",
    fontSize: "0.8rem",
    fontWeight: 700,
    cursor: "pointer",
  },
  followingBtn: {
    border: "1px solid #c9b48f",
    background: "#fff",
    color: "#8a5a2b",
    borderRadius: 999,
    padding: "0.2rem 0.75rem",
    fontSize: "0.8rem",
    fontWeight: 700,
    cursor: "pointer",
  },
  time: {
    marginLeft: "auto",
    fontSize: "0.8rem",
    color: "#9a8c66",
    whiteSpace: "nowrap",
  },
  photo: {
    display: "block",
    width: "100%",
    maxHeight: 640,
    objectFit: "cover",
    background: "#f3eee3",
  },
  actions: {
    display: "flex",
    alignItems: "center",
    gap: "1rem",
    padding: "0.6rem 1rem 0",
  },
  likeBtn: {
    display: "inline-flex",
    alignItems: "center",
    gap: "0.35rem",
    border: "none",
    background: "transparent",
    color: "#8a5a2b",
    fontSize: "1rem",
    fontWeight: 700,
    cursor: "pointer",
    padding: 0,
  },
  likeCount: {
    fontSize: "0.85rem",
  },
  likeStatic: {
    display: "inline-flex",
    alignItems: "center",
    gap: "0.35rem",
    color: "#9a8c66",
    fontSize: "0.85rem",
    fontWeight: 700,
  },
  followerCount: {
    marginLeft: "auto",
    fontSize: "0.8rem",
    color: "#9a8c66",
  },
  captionWrap: {
    padding: "0.6rem 1rem 0.25rem",
    lineHeight: 1.5,
    color: "#2b2318",
  },
  captionAuthor: {
    fontWeight: 700,
    color: "#3a2f1c",
  },
  caption: {
    fontWeight: 400,
  },
  commentsWrap: {
    padding: "0.5rem 1rem 1rem",
  },
  commentList: {
    listStyle: "none",
    margin: "0 0 0.5rem",
    padding: 0,
    display: "flex",
    flexDirection: "column",
    gap: "0.45rem",
  },
  commentItem: {
    display: "flex",
    alignItems: "flex-start",
    gap: "0.5rem",
  },
  commentAvatar: {
    borderRadius: "50%",
    display: "block",
    flex: "0 0 auto",
    marginTop: 2,
    background: "#e7dcc7",
  },
  commentBody: {
    color: "#2b2318",
    lineHeight: 1.45,
    fontSize: "0.9rem",
  },
  commentAuthor: {
    fontWeight: 700,
    color: "#3a2f1c",
  },
  noComments: {
    margin: "0 0 0.5rem",
    color: "#9a8c66",
    fontSize: "0.85rem",
  },
  commentForm: {
    display: "flex",
    gap: "0.5rem",
    alignItems: "center",
  },
  commentInput: {
    flex: 1,
    border: "1px solid #ece6da",
    borderRadius: 999,
    padding: "0.4rem 0.8rem",
    fontSize: "0.9rem",
    fontFamily: "inherit",
  },
  commentSubmit: {
    border: "none",
    background: "#8a5a2b",
    color: "#fff",
    borderRadius: 999,
    padding: "0.4rem 0.9rem",
    fontSize: "0.85rem",
    fontWeight: 700,
    cursor: "pointer",
  },
  commentSignedOut: {
    margin: 0,
    color: "#9a8c66",
    fontSize: "0.85rem",
  },
};
