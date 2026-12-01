// The reusable "Why this? / No ads, ever" panel (Task 10, Req 7.2 / 6.4).
//
// A single presentational component that renders, for one Discovery item:
//   - the plain-language "Why this?" reason naming the viewer's OWN
//     interaction(s) that surfaced the item (Req 6.4), and
//   - the honest "no one paid for this placement / No ads, ever" statement
//     (Req 7.2).
//
// Both strings are produced upstream by `explainDiscoveryItem` in
// lib/discovery.ts (Task 9.2) and passed in here — this component never decides
// *why* an item surfaced, it only presents the reason and the no-ads truth in a
// way that is consistent with the retro visual identity. The Discovery card
// (app/discover/discover-card.tsx) used to inline this block; it now renders
// this component so every Discovery item uses the same panel.
//
// It is deliberately free of any "sponsored"/"promoted"/"ad"/"buy" construct —
// the only ad-related text it can show is the honest statement that nobody paid
// (Property 1 stays intact: there is no paid-placement code path to represent).

import type { CSSProperties } from "react";

import { palette } from "../theme";

export default function WhyThisPanel({
  reason,
  noAdsReason,
}: {
  /** The plain-language reason this item surfaced, from explainDiscoveryItem. */
  reason: string;
  /** The honest "no one paid for this" line, from explainDiscoveryItem. */
  noAdsReason: string;
}) {
  return (
    <div style={styles.why}>
      <p style={styles.whyReason}>
        <span style={styles.whyLabel}>Why this?</span> {reason}
      </p>
      <p style={styles.noAds}>{noAdsReason}</p>
    </div>
  );
}

const styles: Record<string, CSSProperties> = {
  why: {
    margin: "0.6rem 0 0",
    paddingTop: "0.55rem",
    borderTop: `1px solid ${palette.borderFaint}`,
  },
  whyReason: {
    margin: 0,
    color: "#5a4c33",
    fontSize: "0.78rem",
    lineHeight: 1.4,
  },
  whyLabel: {
    fontWeight: 700,
    color: palette.accent,
  },
  noAds: {
    margin: "0.3rem 0 0",
    color: "#9a8a6a",
    fontSize: "0.72rem",
    lineHeight: 1.35,
  },
};
