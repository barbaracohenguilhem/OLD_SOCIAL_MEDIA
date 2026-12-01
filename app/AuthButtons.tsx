// AuthButtons — the sign-in / sign-out header UI (Task 3.2).
//
// This is a React Server Component: it runs on the server, asks "who is signed
// in?" via getCurrentUser(), and renders one of two states:
//
//   SIGNED IN  -> the user's avatar + name, and a "Sign out" button (Req 1.2, 1.3)
//   SIGNED OUT -> a "Sign in with Google" button (Req 1.1)
//
// In development, when the dev-login flag is on, a clearly labelled
// "Developer sign-in (test user)" button also appears so the app can be viewed
// signed-in without Google (Req 1.4). That button never renders in production.
//
// Because this reads the database-backed session on every render, the signed-in
// state survives page refreshes (Req 1.2) — the session lives in the DB + cookie,
// not in client memory.

import Link from "next/link";

import { getCurrentUser } from "@/lib/session";
import { isDevLoginEnabled } from "@/lib/dev-auth";
import {
  signInAsDevTestUser,
  signInWithGoogle,
  signOutEverywhere,
} from "./auth-actions";

const buttonStyle: React.CSSProperties = {
  font: "inherit",
  fontWeight: 600,
  padding: "0.5rem 0.9rem",
  borderRadius: 8,
  border: "1px solid #d6d3e0",
  background: "#fff",
  color: "#2b2440",
  cursor: "pointer",
  lineHeight: 1.2,
};

const primaryButtonStyle: React.CSSProperties = {
  ...buttonStyle,
  background: "#6b4fbb",
  borderColor: "#6b4fbb",
  color: "#fff",
};

const devButtonStyle: React.CSSProperties = {
  ...buttonStyle,
  background: "#fff8e6",
  borderColor: "#e4c868",
  color: "#6a5209",
  borderStyle: "dashed",
};

export default async function AuthButtons() {
  const user = await getCurrentUser();
  const devLogin = isDevLoginEnabled();

  if (user) {
    // The avatar + name link to the signed-in user's own profile (Req 7.1), so
    // their profile is reachable from the header on every page.
    const label = user.name ?? user.email ?? "Signed in";
    const identity = (
      <>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={user.image ?? defaultAvatar(user.name ?? user.email ?? "?")}
          alt=""
          width={32}
          height={32}
          style={{ borderRadius: "50%", display: "block" }}
        />
        <span style={{ fontWeight: 600 }}>{label}</span>
      </>
    );

    return (
      <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
        {user.id ? (
          <Link
            href={`/u/${user.id}`}
            title="View your profile"
            style={{
              display: "flex",
              alignItems: "center",
              gap: "0.5rem",
              color: "#2b2440",
              textDecoration: "none",
            }}
          >
            {identity}
          </Link>
        ) : (
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            {identity}
          </div>
        )}
        <form action={signOutEverywhere}>
          <button type="submit" style={buttonStyle}>
            Sign out
          </button>
        </form>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.4rem", alignItems: "flex-end" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
        <form action={signInWithGoogle}>
          <button type="submit" style={primaryButtonStyle}>
            Sign in with Google
          </button>
        </form>

        {devLogin && (
          <form action={signInAsDevTestUser}>
            <button
              type="submit"
              style={devButtonStyle}
              title="Development only. Signs in as a fake test user so you can see the signed-in UI without Google. Never shown in production."
            >
              Developer sign-in (test user)
            </button>
          </form>
        )}
      </div>

      {devLogin && (
        <p style={{ margin: 0, fontSize: "0.75rem", color: "#9a8c66" }}>
          The dashed button above is a development-only shortcut.
        </p>
      )}
    </div>
  );
}

/** A tiny inline SVG avatar fallback with the user's first initial. */
function defaultAvatar(label: string): string {
  const initial = label.trim().charAt(0).toUpperCase() || "?";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" rx="32" fill="#cbd5e1"/><text x="50%" y="54%" font-family="system-ui,sans-serif" font-size="28" fill="#475569" text-anchor="middle" dominant-baseline="middle">${initial}</text></svg>`;
  return "data:image/svg+xml;utf8," + encodeURIComponent(svg);
}
