// Upload page (/upload).
//
// A server component that gates on sign-in, then renders the client upload
// form. Signed-out visitors are sent to sign in; on success the form itself
// redirects to the home feed.

import Link from "next/link";

import { getCurrentUser } from "@/lib/session";
import UploadForm from "./upload-form";

export const metadata = {
  title: "Share a photo — Veo",
};

export default async function UploadPage() {
  const user = await getCurrentUser();

  return (
    <main
      style={{
        fontFamily: "system-ui, sans-serif",
        maxWidth: 640,
        margin: "0 auto",
        padding: "3rem 1.5rem",
        lineHeight: 1.6,
      }}
    >
      <p style={{ marginBottom: "0.5rem" }}>
        <Link href="/" style={{ color: "#8a5a2b", textDecoration: "none" }}>
          ← Back to feed
        </Link>
      </p>

      <h1 style={{ fontSize: "2rem", marginBottom: "0.25rem" }}>
        Share a photo
      </h1>
      <p style={{ color: "#666", marginTop: 0 }}>
        Pick a photo, choose a retro filter, and add a caption and tags.
      </p>

      <hr
        style={{
          margin: "1.5rem 0 2rem",
          border: "none",
          borderTop: "1px solid #eee",
        }}
      />

      {user ? (
        <UploadForm />
      ) : (
        <div
          style={{
            padding: "1.25rem 1.5rem",
            borderRadius: 8,
            background: "#fff",
            border: "1px solid #eee",
            color: "#444",
          }}
        >
          <p style={{ marginTop: 0 }}>
            You need to be signed in to share a photo.
          </p>
          <p style={{ marginBottom: 0 }}>
            <Link
              href="/api/auth/signin"
              style={{ color: "#8a5a2b", fontWeight: 600 }}
            >
              Sign in to continue →
            </Link>
          </p>
        </div>
      )}
    </main>
  );
}
