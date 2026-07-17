export function SkeletonCard() {
  return (
    <div style={{ width: 200, flexShrink: 0 }}>
      <div className="skeleton" style={{ width: '100%', aspectRatio: '2/3', borderRadius: 'var(--radius-card)' }} />
      <div className="skeleton" style={{ width: '70%', height: 12, marginTop: 8, borderRadius: 4 }} />
    </div>
  );
}

export function SkeletonRow() {
  return (
    <div style={{ padding: '1rem var(--row-padding)' }}>
      <div className="skeleton" style={{ width: 150, height: 20, marginBottom: 16, borderRadius: 4 }} />
      <div style={{ display: 'flex', gap: 16, overflow: 'hidden' }}>
        {Array.from({ length: 8 }, (_, i) => <SkeletonCard key={i} />)}
      </div>
    </div>
  );
}

export function SkeletonHero() {
  return (
    <div style={{ width: '100%', height: '80vh', position: 'relative' }}>
      <div className="skeleton" style={{ position: 'absolute', inset: 0 }} />
      <div style={{ position: 'absolute', bottom: '15%', left: 'var(--row-padding)', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="skeleton" style={{ width: 300, height: 40, borderRadius: 4 }} />
        <div className="skeleton" style={{ width: 450, height: 16, borderRadius: 4 }} />
        <div className="skeleton" style={{ width: 350, height: 16, borderRadius: 4 }} />
        <div style={{ display: 'flex', gap: 12, marginTop: 8 }}>
          <div className="skeleton" style={{ width: 120, height: 44, borderRadius: 'var(--radius-sm)' }} />
          <div className="skeleton" style={{ width: 140, height: 44, borderRadius: 'var(--radius-sm)' }} />
        </div>
      </div>
    </div>
  );
}
