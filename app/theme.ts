// Shared retro visual identity (Task 10, Req 7.3).
//
// The warm "2010 Instagram" palette and a few shared presentational pieces were
// previously duplicated inline across the feed, discover, upload, and auth
// screens. This module gathers the palette into named tokens and provides the
// handful of style fragments that every screen shares (the page container, the
// warm card, the pill-shaped primary link, and the friendly empty-state panel),
// so the identity stays consistent and ad-free on every screen.
//
// This is PURELY additive and presentational: existing screens keep their own
// inline styles working exactly as before; new code (the profile page and the
// WhyThisPanel) builds on these tokens, and the existing screens can adopt them
// incrementally without any behavioral change.

import type { CSSProperties } from "react";

/**
 * The retro palette. One source of truth for the warm browns, parchment
 * surfaces, and muted text that define the look. Names describe the role, not
 * the hex, so a future reskin touches only this object.
 */
export const palette = {
  /** Primary accent — the warm brand brown used for links, buttons, labels. */
  accent: "#8a5a2b",
  /** Darkest ink, for headings and author names. */
  ink: "#3a2f1c",
  /** Body ink, a touch softer than headings. */
  text: "#2b2318",
  /** Muted brown for secondary text (timestamps, counts, hints). */
  muted: "#7a6c52",
  /** Faintest brown for the smallest, least-important text. */
  faint: "#9a8c66",
  /** Card / panel surface. */
  surface: "#fff",
  /** Warm hairline border around cards and panels. */
  border: "#ece6da",
  /** Even fainter hairline, used inside cards (e.g. the "Why this?" divider). */
  borderFaint: "#f1ece2",
  /** Parchment placeholder behind images and avatars while they load. */
  placeholder: "#f3eee3",
  /** Avatar fallback background. */
  avatarBg: "#e7dcc7",
} as const;

/** The soft shadow shared by every warm card and panel. */
export const cardShadow = "0 1px 2px rgba(80, 60, 30, 0.05)";

/** The app's base font stack. */
export const fontStack = "system-ui, sans-serif";

/**
 * A warm, rounded card surface — the shared look of a feed post, a discover
 * tile, and a profile grid cell.
 */
export const cardSurface: CSSProperties = {
  background: palette.surface,
  border: `1px solid ${palette.border}`,
  borderRadius: 12,
  overflow: "hidden",
  boxShadow: cardShadow,
};

/** The pill-shaped primary call-to-action link/button (e.g. "Share a photo"). */
export const primaryPill: CSSProperties = {
  display: "inline-block",
  fontWeight: 700,
  padding: "0.55rem 1.2rem",
  borderRadius: 999,
  background: palette.accent,
  color: "#fff",
  textDecoration: "none",
};

/** A page container: centered column with the retro font and comfortable lines. */
export function pageContainer(maxWidth: number): CSSProperties {
  return {
    fontFamily: fontStack,
    maxWidth,
    margin: "0 auto",
    padding: "2.5rem 1.5rem 4rem",
    lineHeight: 1.6,
  };
}

/** The friendly empty-state / message panel shared across screens. */
export const emptyPanel: CSSProperties = {
  textAlign: "center",
  padding: "2.5rem 1.5rem",
  background: palette.surface,
  border: `1px solid ${palette.border}`,
  borderRadius: 12,
  color: "#5a4c33",
  maxWidth: 520,
  margin: "0 auto",
};

/** A circular avatar image of the given size, with the parchment fallback. */
export function avatarStyle(size: number): CSSProperties {
  return {
    width: size,
    height: size,
    borderRadius: "50%",
    display: "block",
    flex: "0 0 auto",
    background: palette.avatarBg,
  };
}

/**
 * A tiny inline SVG avatar fallback showing the label's first initial, in the
 * retro palette. Shared so the feed, discover, profile, and auth avatars all
 * fall back to the same friendly placeholder.
 */
export function defaultAvatar(label: string, size = 64): string {
  const initial = label.trim().charAt(0).toUpperCase() || "?";
  const fontSize = Math.round(size * 0.44);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">` +
    `<rect width="${size}" height="${size}" rx="${size / 2}" fill="${palette.avatarBg}"/>` +
    `<text x="50%" y="54%" font-family="system-ui,sans-serif" font-size="${fontSize}" ` +
    `fill="${palette.accent}" text-anchor="middle" dominant-baseline="middle">${initial}</text>` +
    `</svg>`;
  return "data:image/svg+xml;utf8," + encodeURIComponent(svg);
}
