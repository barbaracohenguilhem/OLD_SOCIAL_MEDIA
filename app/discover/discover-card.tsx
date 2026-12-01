// A single Discovery grid tile (Task 9.1, Req 6.1/6.3).
//
// Presentational server component: it draws one ranked public post inside the
// masonry grid — the image, the author (avatar + name), and the caption. It is
// deliberately plain: no like/comment/follow controls (that's the feed's job),
// and absolutely no "sponsored"/"promoted"/"ad"/"buy" construct of any kind
// (Req 6.3 / Property 1). A Discovery tile is just a photo someone shared,
// surfaced because it matched the viewer's taste — never because anyone paid.
//
// Task 9.2 adds a per-item "Why this?" explanation: a plain-language reason,
// derived only from the viewer's own taste, naming the interaction(s) that
// surfaced this photo — plus the honest "no one paid for this" truth. The
// reason/noAdsReason strings are produced by explainDiscoveryItem in
// lib/discovery.ts. Task 10 moves the rendering of that block into the reusable
// WhyThisPanel component (app/components/WhyThisPanel.tsx), so Discovery items
// and any future surface share one "Why this? / No ads, ever" panel.

import Link from "next/link";

import WhyThisPanel from "../components/WhyThisPanel";
import { defaultAvatar, palette } from "../theme";

export type DiscoverItem = {
  id: string;
  imageUrl: string;
  caption: string | null;
  author: {
    /** The author's id, used to link the avatar + name to their profile. */
    id: string;
    name: string | null;
    image: string | null;
  };
  /**
   * The plain-language "Why this?" reason, naming the viewer's own
   * interaction(s) that surfaced this item (Req 6.4). Always present.
   */
  reason: string;
  /** The honest "no one paid for this" line shown beneath the reason. */
  noAdsReason: string;
};

export default function DiscoverCard({ item }: { item: DiscoverItem }) {
  const authorName = item.author.name ?? "Someone";

  return (
    <figure style={styles.tile}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={item.imageUrl}
        alt={item.caption ?? `A photo shared by ${authorName}`}
        style={styles.photo}
        loading="lazy"
      />
      <figcaption style={styles.meta}>
        {/* Author links to their profile (Task 10, Req 7.1). */}
        <Link href={`/u/${item.author.id}`} style={styles.authorRow}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={item.author.image ?? defaultAvatar(authorName, 48)}
            alt=""
            width={24}
            height={24}
            style={styles.avatar}
          />
          <span style={styles.authorName}>{authorName}</span>
        </Link>
        {item.caption && <p style={styles.caption}>{item.caption}</p>}
        {/* Per-item explainability (Task 9.2/10, Req 6.4/7.2): why this
            surfaced, in plain language, plus the honest no-ads truth — rendered
            by the shared "Why this? / No ads, ever" panel. */}
        <WhyThisPanel reason={item.reason} noAdsReason={item.noAdsReason} />
      </figcaption>
    </figure>
  );
}

const styles: Record<string, React.CSSProperties> = {
  // `break-inside: avoid` keeps a tile from splitting across masonry columns.
  tile: {
    margin: "0 0 1rem",
    breakInside: "avoid",
    background: palette.surface,
    border: `1px solid ${palette.border}`,
    borderRadius: 12,
    overflow: "hidden",
    boxShadow: "0 1px 2px rgba(80, 60, 30, 0.05)",
  },
  photo: {
    display: "block",
    width: "100%",
    height: "auto",
    background: palette.placeholder,
  },
  meta: {
    padding: "0.6rem 0.75rem 0.75rem",
  },
  authorRow: {
    display: "flex",
    alignItems: "center",
    gap: "0.45rem",
    textDecoration: "none",
  },
  avatar: {
    borderRadius: "50%",
    display: "block",
    flex: "0 0 auto",
    background: palette.avatarBg,
  },
  authorName: {
    fontWeight: 700,
    color: palette.ink,
    fontSize: "0.85rem",
  },
  caption: {
    margin: "0.5rem 0 0",
    color: palette.text,
    fontSize: "0.9rem",
    lineHeight: 1.45,
  },
};
