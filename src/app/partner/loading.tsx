/** Content-area skeleton; the partner sidebar and top bar stay in place while a page loads. */
export default function PartnerLoading() {
  return (
    <div role="status" aria-live="polite" aria-label="Loading">
      <div className="skeleton" style={{ height: 30, width: 260, borderRadius: 8 }} />
      <div className="skeleton" style={{ height: 14, width: 420, maxWidth: "80%", borderRadius: 6, marginTop: 10 }} />
      <div className="pt-kpis" style={{ marginTop: 22 }}>
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="skeleton pt-sk-kpi" />
        ))}
      </div>
      <div className="pt-split" style={{ marginTop: 16 }}>
        <div className="skeleton pt-sk-block" />
        <div className="skeleton pt-sk-block" />
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  );
}
