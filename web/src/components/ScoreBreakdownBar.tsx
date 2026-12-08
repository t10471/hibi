import { ScoreBreakdown } from '../types';
import { detectGateReasons, isFearBypassEffective, SCORE_AXES, scoreColorMeta } from '../utils/verdictMeta';

interface ScoreBreakdownBarProps {
  score?: number;
  breakdown?: ScoreBreakdown;
  gateBlocked?: boolean;
  gateReasons?: string[];
  fearBypass?: boolean;
  fearBypassReason?: string;
  onOpenGuide?: () => void;
}

export function ScoreBreakdownBar({
  score,
  breakdown,
  gateBlocked,
  gateReasons,
  fearBypass,
  fearBypassReason,
  onOpenGuide,
}: ScoreBreakdownBarProps) {
  if (typeof score !== 'number' && !breakdown) return null;

  const bypassActive = isFearBypassEffective(breakdown, fearBypass);
  const detectedReasons = detectGateReasons(breakdown, gateBlocked, gateReasons, fearBypass);
  const isBlocked = detectedReasons.length > 0;
  const rawTotal =
    typeof score === 'number'
      ? score
      : SCORE_AXES.reduce((acc, ax) => acc + (breakdown?.[ax.key] ?? 0), 0);
  const computedTotal = isBlocked ? Math.min(rawTotal, 59) : rawTotal;
  const meta = scoreColorMeta(computedTotal, isBlocked);
  const gapToTrial = Math.max(0, 60 - computedTotal);
  const gapToFull = Math.max(0, 70 - computedTotal);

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
        <span
          style={{
            fontSize: 11,
            fontWeight: 600,
            color: isBlocked ? '#991b1b' : computedTotal >= 70 ? '#166534' : computedTotal >= 60 ? '#0369a1' : '#475569',
          }}
        >
          {isBlocked
            ? `🚫 ゲートNG（${detectedReasons.join('・')}）`
            : computedTotal >= 70
            ? '🚀 本買いライン達成（70点+）'
            : computedTotal >= 60
            ? `🌱 お試し買い圏（あと ${gapToFull}点 で本買い）`
            : `あと ${gapToTrial}点 でお試し買い（60点基準）`}
        </span>
        {bypassActive && !isBlocked && (
          <span
            title={fearBypassReason || 'Extreme Fear 連れ安バイパスによりチャートゲートを解除'}
            style={{
              fontSize: 10,
              fontWeight: 700,
              padding: '1px 7px',
              borderRadius: 999,
              background: '#fff7ed',
              color: '#c2410c',
              border: '1px solid #fdba74',
            }}
          >
            🔥 Fear連れ安バイパス{fearBypassReason ? `（${fearBypassReason}）` : ''}
          </span>
        )}
        {onOpenGuide && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenGuide();
            }}
            style={{
              fontSize: 10,
              color: '#4338ca',
              background: '#eef2ff',
              border: '1px solid #c7d2fe',
              borderRadius: 999,
              padding: '1px 8px',
              cursor: 'pointer',
              fontWeight: 600,
            }}
          >
            📖 見方ガイド →
          </button>
        )}
      </div>

      {breakdown && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))',
            gap: 6,
          }}
        >
          {SCORE_AXES.map((ax) => {
            const val = breakdown[ax.key];
            if (typeof val !== 'number') return null;
            const bypassedTech = ax.key === 'technical' && bypassActive;
            const hitGate = typeof ax.gateThreshold === 'number' && val <= ax.gateThreshold && !bypassedTech;
            const pct = Math.max(0, Math.min(100, Math.round((val / ax.max) * 100)));
            const statusText = hitGate
              ? '🚫 ゲートNG'
              : bypassedTech
              ? '🔥 連れ安バイパス'
              : pct >= 70
              ? '🟢 高い点'
              : pct >= 50
              ? '🟡 ふつう'
              : '⚪ 低い点';
            const barColor = hitGate
              ? '#dc2626'
              : bypassedTech
              ? '#ea580c'
              : pct >= 70
              ? '#16a34a'
              : pct >= 50
              ? '#d97706'
              : '#94a3b8';
            return (
              <div
                key={ax.key}
                title={`${ax.question}\n${ax.high}\n${ax.mid}\n${ax.low}`}
                style={{
                  background: hitGate ? '#fef2f2' : bypassedTech ? '#fff7ed' : 'white',
                  border: `1px solid ${hitGate ? '#fca5a5' : bypassedTech ? '#fdba74' : '#e2e8f0'}`,
                  borderRadius: 6,
                  padding: '5px 8px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, color: '#0f172a', marginBottom: 2 }}>
                  <span style={{ fontWeight: 'bold' }}>{ax.label}</span>
                  <span style={{ fontWeight: 'bold' }}>
                    {val}/{ax.max}
                  </span>
                </div>
                <div style={{ height: 5, background: '#e2e8f0', borderRadius: 999, overflow: 'hidden', marginBottom: 3 }}>
                  <div style={{ width: `${pct}%`, height: '100%', background: barColor }} />
                </div>
                <div
                  style={{
                    fontSize: 10,
                    fontWeight: hitGate || bypassedTech ? 'bold' : 'normal',
                    color: hitGate ? '#991b1b' : bypassedTech ? '#c2410c' : '#64748b',
                  }}
                >
                  {statusText}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
