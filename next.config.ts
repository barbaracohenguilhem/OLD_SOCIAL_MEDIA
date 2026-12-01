import type { NextConfig } from "next";

// Veo is zero-config on Vercel: Next.js App Router deploys without extra
// settings. We intentionally keep this file minimal.
//
// About images: every photo in the app (feed, profile grid, discovery tiles,
// avatars, upload preview) is rendered with a plain <img> tag, NOT next/image.
// Plain <img> loads any remote URL directly, so Cloudinary images
// (https://res.cloudinary.com/...) work on Vercel with no extra config.
//
// If you ever switch to next/image for automatic optimisation, you MUST
// allow the Cloudinary host, or those images will 400. Uncomment the block
// below at that point:
//
//   images: {
//     remotePatterns: [
//       { protocol: "https", hostname: "res.cloudinary.com" },
//     ],
//   },
const nextConfig: NextConfig = {};

export default nextConfig;
