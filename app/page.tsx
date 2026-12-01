// Placeholder home page for the project skeleton (Task 1).
// It also demonstrates that the app can read an environment variable,
// which is one of the Task 1 verification steps.

export default function Home() {
  // APP_NAME is read on the server from .env.local. It falls back to a
  // default so the page still renders before the env file is filled in.
  const appName = process.env.APP_NAME ?? "Veo";
  const envWasRead = process.env.APP_NAME ? "yes" : "no (using default)";

  return (
    <main
      style={{
        fontFamily: "system-ui, sans-serif",
        maxWidth: 640,
        margin: "0 auto",
        padding: "4rem 1.5rem",
        lineHeight: 1.6,
      }}
    >
      <h1 style={{ fontSize: "2.5rem", marginBottom: "0.5rem" }}>
        {appName}
      </h1>
      <p style={{ fontSize: "1.2rem", color: "#555" }}>
        Old Social Media — photo sharing the way it used to be. No ads, ever.
      </p>

      <hr style={{ margin: "2rem 0", border: "none", borderTop: "1px solid #eee" }} />

      <p style={{ color: "#777" }}>
        This is the starting skeleton. The real features (sign-in, posting,
        feed, and the discovery &ldquo;museum of your taste&rdquo;) arrive in
        later steps.
      </p>

      <p style={{ color: "#777" }}>
        <strong>Environment check:</strong> could the app read a value from{" "}
        <code>.env.local</code>? <strong>{envWasRead}</strong>
      </p>
    </main>
  );
}
