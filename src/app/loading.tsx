export default function Loading() {
  return (
    <div role="status" aria-live="polite" aria-label="Loading" className="stack">
      <div className="skeleton sk-title" />
      <div className="skeleton sk-line" style={{ width: "60%" }} />
      <div className="grid-3" style={{ marginTop: 24 }}>
        <div className="skeleton sk-card" />
        <div className="skeleton sk-card" />
        <div className="skeleton sk-card" />
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  );
}
