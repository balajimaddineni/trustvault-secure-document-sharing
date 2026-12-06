"use client";

import { useEffect } from "react";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Vaultline page error:", error);
  }, [error]);

  return (
    <main className="setup-shell">
      <section className="setup-card">
        <p className="eyebrow">WORKSPACE ERROR</p>
        <h1>We could not load your workspace</h1>
        <p className="setup-copy">
          Your files remain private. Refresh the workspace or check the Supabase
          connection and database migration.
        </p>
        <button className="primary-button" onClick={reset}>Try again</button>
      </section>
    </main>
  );
}
