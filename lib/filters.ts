// Retro-filter catalogue — safe to import from BOTH client and server.
//
// This holds only plain data (ids, labels, and the Cloudinary transformation
// recipes). It imports nothing from the Cloudinary SDK, so bundling it into a
// client component does not drag Node-only modules (fs, etc.) into the browser.
// The server-only upload logic lives in lib/cloudinary.ts, which imports from
// here.
//
// Each filter maps to a Cloudinary transformation. These are a small, curated
// set of recognisable "old Instagram" looks rather than an overwhelming grid:
//   - none      : no colour change, just a sane size cap
//   - sepia     : warm brown wash, the classic aged-photo look
//   - grayscale : black & white
//   - vintage   : a warm, faded film look (sepia + brightness/saturation tweak)
//   - cool      : a cold, bluish tone

export const RETRO_FILTERS = [
  {
    id: "none",
    label: "No filter",
    // Only constrain the size so huge originals don't blow up the layout.
    transformation: [{ width: 1080, crop: "limit" as const }],
  },
  {
    id: "sepia",
    label: "Sepia",
    transformation: [
      { width: 1080, crop: "limit" as const },
      { effect: "sepia:80" },
    ],
  },
  {
    id: "grayscale",
    label: "Black & white",
    transformation: [
      { width: 1080, crop: "limit" as const },
      { effect: "grayscale" },
    ],
  },
  {
    id: "vintage",
    label: "Warm vintage",
    transformation: [
      { width: 1080, crop: "limit" as const },
      { effect: "sepia:40" },
      { effect: "brightness:10" },
      { effect: "saturation:-20" },
      { effect: "contrast:10" },
    ],
  },
  {
    id: "cool",
    label: "Cool tone",
    transformation: [
      { width: 1080, crop: "limit" as const },
      { effect: "blue:30" },
      { effect: "saturation:-10" },
    ],
  },
] as const;

export type RetroFilterId = (typeof RETRO_FILTERS)[number]["id"];

const FILTER_IDS = new Set<string>(RETRO_FILTERS.map((f) => f.id));

/** The default filter used when none is supplied or the value is unknown. */
export const DEFAULT_FILTER_ID: RetroFilterId = "none";

/** Type guard: is this string one of our known filter ids? */
export function isRetroFilterId(value: unknown): value is RetroFilterId {
  return typeof value === "string" && FILTER_IDS.has(value);
}

/**
 * Look up the transformation for a filter id, falling back to the default when
 * the id is missing or unrecognised. Always returns a usable transformation.
 */
export function transformationFor(filterId: string): unknown[] {
  const match = RETRO_FILTERS.find((f) => f.id === filterId);
  const chosen = match ?? RETRO_FILTERS.find((f) => f.id === DEFAULT_FILTER_ID)!;
  // Spread to a plain mutable array for the SDK's loose typing.
  return [...chosen.transformation];
}
