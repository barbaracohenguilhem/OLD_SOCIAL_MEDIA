// Cloudinary configuration and the server-only upload helper.
//
// SERVER ONLY: this module imports the Cloudinary Node SDK, which depends on
// Node built-ins (fs, etc.). Never import it from a client component — import
// the filter catalogue from lib/filters.ts instead (that file is client-safe).
//
// Cloudinary stores every uploaded photo and applies the retro filter as a
// server-side transformation, so the URL we persist already points at the
// filtered image. All three credentials come from one free Cloudinary account
// and live in .env.local (see KEYS.md -> "Cloudinary"):
//
//   CLOUDINARY_CLOUD_NAME
//   CLOUDINARY_API_KEY
//   CLOUDINARY_API_SECRET
//
// Nothing here throws at import time when the keys are blank, so the app still
// builds and runs before the account exists; a real upload only works once the
// three values are filled in.

import { v2 as cloudinary } from "cloudinary";

import { transformationFor } from "@/lib/filters";

// Re-export the client-safe catalogue bits so existing server imports still
// work, without those importers reaching into the SDK themselves.
export {
  RETRO_FILTERS,
  DEFAULT_FILTER_ID,
  isRetroFilterId,
  type RetroFilterId,
} from "@/lib/filters";

// Configure the SDK from the environment. `secure: true` makes Cloudinary hand
// back https URLs, which is what we store and render.
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
  secure: true,
});

/**
 * True when all three Cloudinary credentials are present. The route uses this
 * to return a clear "add your keys" message instead of a cryptic SDK error.
 */
export function isCloudinaryConfigured(): boolean {
  return Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET,
  );
}

/**
 * Upload image bytes to Cloudinary with the chosen retro filter baked in, and
 * return the secure (https) URL of the stored, filtered image.
 *
 * The transformation is applied as an *eager* transformation and also as the
 * delivered URL, so the URL we persist already points at the filtered result
 * (Req 2.2). Throws if the upload fails — callers MUST treat a throw as "do not
 * create a Post" (Req 2.4 / Property 4).
 */
export async function uploadImageWithFilter(
  bytes: Buffer,
  filterId: string,
): Promise<string> {
  const transformation = transformationFor(filterId);

  const result = await new Promise<{ secure_url?: string }>(
    (resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          folder: "veo",
          resource_type: "image",
          // Bake the retro look into the stored asset.
          transformation,
          eager: [{ transformation }],
        },
        (error, uploaded) => {
          if (error) {
            reject(error);
            return;
          }
          if (!uploaded) {
            reject(new Error("Cloudinary returned no result"));
            return;
          }
          resolve(uploaded);
        },
      );
      stream.end(bytes);
    },
  );

  if (!result.secure_url) {
    throw new Error("Cloudinary upload did not return a URL");
  }
  return result.secure_url;
}

export { cloudinary };
