"use client";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <head>
        <title>Application Error | CloudScale</title>
      </head>
      <body style={{ margin: 0, background: "#171713", color: "#f2efe5", fontFamily: "system-ui, sans-serif" }}>
        <main style={{ maxWidth: "32rem", margin: "clamp(3rem, 18vh, 12rem) auto 0", padding: "1.5rem" }}>
          <p style={{ color: "#ffab88", fontWeight: 700 }}>CloudScale</p>
          <h1>Something went wrong</h1>
          <p>Try loading this page again.</p>
          {error.digest && <p>Error reference <code>{error.digest}</code></p>}
          <button type="button" onClick={reset} style={{ minHeight: "44px", background: "#ff8b62", color: "#21170f", border: "1px solid #ff8b62", padding: "0.5rem 1rem", font: "inherit", cursor: "pointer" }}>Try again</button>
        </main>
      </body>
    </html>
  );
}
