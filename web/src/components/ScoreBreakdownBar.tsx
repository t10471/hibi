import { ScoreBreakdown } from '../types';
import { SCORE_AXES, scoreColorMeta } from '../utils/verdictMeta';

interface ScoreBreakdownBarProps {
  score?: number;
  breakdown?: ScoreBreakdown;
}

export function ScoreBreakdownBar({ score, breakdown }: ScoreBreakdownBarProps) {
  if (typeof score !== 'number' && !breakdown) return null;

  const computedTotal =
    typeof score === 'number'
      ? score
      : SCORE_AXES.reduce((acc, ax) => acc + (breakdown?.[ax.key] ?? 0), 0);
  const meta = scoreColorMeta(computedTotal);

  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span
          style={{
            fontSize: 11,
            fontWeight: 'bold',
            padding: '2px 8px',
            borderRadius: 999,
            background: meta.bg,
            color: meta.color,
            border: `1px solid ${meta.border}`,
          }}
        >
          🎯 総合 {computedTotal}/100点
        </span>
        <span style={{ fontSize: 11, color: '#64748b' }}>{meta.tierLabel}</span>
      </div>

      {breakdown && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(115px, 1fr))',
            gap: 6,
          }}
        >
          {SCORE_AXES.map((ax) => {
            const val = breakdown[ax.key];
            if (typeof val !== 'number') return null;
            const pct = Math.max(0, Math.min(100, Math.round((val / ax.max) * 100)));
            const barColor = pct >= 70 ? '#16a34a' : pct >= 50 ? '#d97706' : '#94a3b8';
            return (
              <div
                key={ax.key}
                style={{
                  background: 'white',
                  border: '1px solid #e2e8f0',
                  borderRadius: 6,
                  padding: '4px 7px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: '#334155', marginBottom: 3 }}>
                  <span style={{ fontWeight: 600 }}>{ax.label}</span>
                  <span style={{ fontWeight: 'bold' }}>
                    {val}/{ax.max}
                  </span>
                </div>
                <div style={{ height: 4, background: '#e2e8f0', borderRadius: 999, overflow: 'hidden' }}>
                  <div style={{ width: `${pct}%`, height: '100%', background: barColor }} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
