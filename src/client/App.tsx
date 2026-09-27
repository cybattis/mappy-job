import React, { useEffect, useState } from "react";

export interface ReadinessCheck {
  name: string;
  status: "ready" | "degraded";
  message: string;
}

export interface Readiness {
  overall: "ready" | "degraded";
  checkedAt: string;
  checks: ReadinessCheck[];
}

export const App: React.FC = () => {
  const [data, setData] = useState<Readiness | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/readiness")
      .then(async (res) => {
        const json = await res.json();
        setData(json);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Failed to load status");
      })
      .finally(() => {
        setLoading(false);
      });
  }, []);

  if (loading) {
    return (
      <main className="container">
        <h1>France Job Map</h1>
        <p>Checking system readiness...</p>
      </main>
    );
  }

  if (error || !data) {
    return (
      <main className="container">
        <h1>France Job Map</h1>
        <div className="card">
          <h2>System Unavailable</h2>
          <p>{error || "No readiness data returned."}</p>
        </div>
      </main>
    );
  }

  const isReady = data.overall === "ready";

  return (
    <main className="container">
      <header>
        <h1>France Job Map</h1>
        <p>Local Runtime Foundation</p>
      </header>

      <section className="card" aria-labelledby="status-heading">
        <div className="check-header">
          <h2 id="status-heading" style={{ margin: 0 }}>
            System Status
          </h2>
          <span
            className={`badge ${isReady ? "badge-ready" : "badge-degraded"}`}
            role="status"
          >
            {isReady ? "[Ready]" : "[Degraded]"}
          </span>
        </div>
        <p style={{ margin: "0.5rem 0", fontSize: "0.875rem", color: "#64748b" }}>
          Checked at: {new Date(data.checkedAt).toLocaleString()}
        </p>

        <ul aria-label="Readiness checks">
          {data.checks.map((check) => {
            const checkReady = check.status === "ready";
            return (
              <li key={check.name}>
                <div className="check-header">
                  <span className="check-name">{check.name.replace("-", " ")}</span>
                  <span
                    className={`badge ${
                      checkReady ? "badge-ready" : "badge-degraded"
                    }`}
                  >
                    {checkReady ? "OK" : "DEGRADED"}
                  </span>
                </div>
                <div className="check-message">{check.message}</div>
              </li>
            );
          })}
        </ul>
      </section>
    </main>
  );
};
