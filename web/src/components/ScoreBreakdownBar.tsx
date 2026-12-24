import { PriceZone, ScoreBreakdown, SimpleGates, TechnicalSignal } from '../types';
import { detectGateReasons, isFearBypassEffective, SCORE_AXES, scoreColorMeta } from '../utils/verdictMeta';

interface ScoreBreakdownBarProps {
  score?: number | null;
  breakdown?: ScoreBreakdown | null;
  gates?: SimpleGates;
  priceZone?: PriceZone;
  priceDiffPct?: number;
  targetBuyUpper?: string;
  technicalSignals?: TechnicalSignal[];
  actionSuggestion?: string;
  scheduleEarly?: boolean;
  nextStepNotifyDate?: string;
  recentBuyCooldown?: boolean;
  lastBuyDate?: string;
  daysSinceLastBuy?: number | null;
  verdict?: string;
  allStepsDone?: boolean;
  entryTier?: 'FULL' | 'TRIAL' | 'WAIT' | 'BLOCKED';
  gateBlocked?: boolean;
  gateReasons?: string[];
  fearBypass?: boolean;
  fearBypassReason?: string;
  onOpenGuide?: () => void;
}

const PRICE_ZONE_META: Record<
  PriceZone,
  { label: string; bg: string; color: string; border: string }
> = {
  IN_ZONE: {
    label: '🎯 買いたい金額圏内（本買い）',
    bg: '#dcfce7',
    color: '#166534',
    border: '#86efac',
  },
  NEAR_ZONE: {
    label: '🟡 買いたい金額の少し上（お試し/指値）',
    bg: '#e0f2fe',
    color: '#0369a1',
    border: '#7dd3fc',
  },
  ABOVE_ZONE: {
    label: '✋ 買いたい金額より上（押し目待ち）',
    bg: '#f1f5f9',
    color: '#475569',
    border: '#cbd5e1',
  },
};

export function computeClientActionSuggestion(
  verdict?: string,
  gates?: SimpleGates,
  priceZone?: PriceZone,
  gateBlocked?: boolean,
  gateReasons?: string[],
  technicalSignals?: TechnicalSignal[],
  allStepsDone?: boolean,
): string {
  const v = (verdict || '').toUpperCase();
  const sigs = technicalSignals || [];
  const hasBull = sigs.some((s) => s.kind === 'BULL');
  const hasBear = sigs.some((s) => s.kind === 'BEAR');
  const hasNeutral = sigs.some((s) => s.kind === 'NEUTRAL');

  if (gateBlocked || (gateReasons && gateReasons.length > 0)) {
    if (gates?.premise === 'NG') return '🚨 前提崩壊：買わずに撤退／除外を検討';
    return `🚫 ゲートNG見送り（${(gateReasons && gateReasons.length > 0 ? gateReasons : ['ゲートNG']).join('・')}）`;
  }
  if (v === 'TRIM') return '💰 目標到達・過熱：一部利確・縮小を検討';
  if (v === 'SELL') return '🚨 撤退売り推奨';
  if (v === 'DROP') return '🗑️ Watch除外を検討';
  if (allStepsDone) {
    return '✅ 予定枠(100%)購入完了済み：保有継続（さらに買い増すなら追加ステップを作成）';
  }

  if (priceZone === 'IN_ZONE') {
    if (hasBear && !hasBull) return '⚖️ 予定枠の半分(50%)で少額打診、または少し下に指値';
    if (hasBull) return '🚀 予定枠フル(100%)で本買い好機（強気サインあり）';
    if (hasNeutral) return '🎯 予定枠どおり(80〜100%)で仕込み好機（収縮・節目）';
    return '🎯 予定枠どおり(80〜100%)で本買い';
  }
  if (priceZone === 'NEAR_ZONE') {
    if (hasBear && !hasBull) return '✋ 警戒サインありのため見送り（買いたい金額まで待つ）';
    if (hasBull) return '🌱 半分(50%)で今乗る＋残りは買いたい金額に指値';
    return '📝 飛びつかず買いたい金額に指値して待つ';
  }
  if (priceZone === 'ABOVE_ZONE') {
    if (hasBear) return '✋ 高値圏＋警戒サイン：買わない（保有中なら過熱注意）';
    if (hasBull) return '✋ 買わない（高値追い禁止・保有継続の安心材料）';
    return '✋ 買わない（買いたい金額まで押し目待ち）';
  }
  return '';
}

export function ScoreBreakdownBar({
  score,
  breakdown,
  gates,
  priceZone,
  priceDiffPct,
  targetBuyUpper,
  technicalSignals,
  actionSuggestion,
  scheduleEarly,
  nextStepNotifyDate,
  recentBuyCooldown,
  lastBuyDate,
  daysSinceLastBuy,
  verdict,
  allStepsDone,
  gateBlocked,
  gateReasons,
  fearBypass,
  fearBypassReason,
  onOpenGuide,
}: ScoreBreakdownBarProps) {
  // New 3-gate + price-zone model (no 100-point score)
  if (gates) {
    const isBlocked = Boolean(gateBlocked) || (gateReasons && gateReasons.length > 0);
    const zoneMeta = priceZone ? PRICE_ZONE_META[priceZone] : null;
    const diffLabel =
      typeof priceDiffPct === 'number'
        ? ` (${priceDiffPct >= 0 ? '+' : ''}${priceDiffPct.toFixed(1)}%${targetBuyUpper ? ` / 上限${targetBuyUpper}` : ''})`
        : targetBuyUpper
        ? ` (上限${targetBuyUpper})`
        : '';

    const gateChips: { key: keyof SimpleGates; label: string }[] = [
      { key: 'premise', label: '前提' },
      { key: 'event', label: 'イベント' },
      { key: 'knife', label: 'ナイフ回避' },
    ];

    return (
      <div style={{ display: 'grid', gap: 6 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {isBlocked ? (
            <span
              style={{
                fontSize: 11,
                fontWeight: 'bold',
                padding: '2px 8px',
                borderRadius: 999,
                background: '#fee2e2',
                color: '#991b1b',
                border: '1px solid #fca5a5',
              }}
            >
              🚫 ゲートNG（{(gateReasons && gateReasons.length > 0 ? gateReasons : ['買い見送り']).join('・')}）
            </span>
          ) : zoneMeta ? (
            <span
              style={{
                fontSize: 11,
                fontWeight: 'bold',
                padding: '2px 8px',
                borderRadius: 999,
                background: zoneMeta.bg,
                color: zoneMeta.color,
                border: `1px solid ${zoneMeta.border}`,
              }}
            >
              {zoneMeta.label}
              {diffLabel}
            </span>
          ) : null}

          {gateChips.map((chip) => {
            const state = gates[chip.key];
            if (!state) return null;
            const bypassed = chip.key === 'knife' && state === 'NG' && Boolean(fearBypass) && !isBlocked;
            const ok = state === 'OK' || bypassed;
            return (
              <span
                key={chip.key}
                style={{
                  fontSize: 10,
                  fontWeight: 700,
                  padding: '2px 7px',
                  borderRadius: 999,
                  background: bypassed ? '#fff7ed' : ok ? '#f0fdf4' : '#fef2f2',
                  color: bypassed ? '#c2410c' : ok ? '#15803d' : '#b91c1c',
                  border: `1px solid ${bypassed ? '#fdba74' : ok ? '#bbf7d0' : '#fecaca'}`,
                }}
              >
                {bypassed ? '🔥 ナイフ(Fear解除)' : ok ? `✅ ${chip.label}` : `🚫 ${chip.label}NG`}
              </span>
            );
          })}

          {recentBuyCooldown && (
            <span
              style={{
                fontSize: 10,
                fontWeight: 700,
                padding: '2px 7px',
                borderRadius: 999,
                background: '#fef3c7',
                color: '#92400e',
                border: '1px solid #fde68a',
              }}
            >
              ⏳ クールダウン中
              {lastBuyDate
                ? `（前回 ${lastBuyDate.slice(5).replace('-', '/')}${typeof daysSinceLastBuy === 'number' ? ` から${daysSinceLastBuy}日` : ''} / 14日未満）`
                : '（14日未満）'}
            </span>
          )}

          {scheduleEarly && !recentBuyCooldown && (
            <span
              style={{
                fontSize: 10,
                fontWeight: 700,
                padding: '2px 7px',
                borderRadius: 999,
                background: '#f3e8ff',
                color: '#6b21a8',
                border: '1px solid #d8b4fe',
              }}
            >
              🗓️ 時期前
              {nextStepNotifyDate
                ? `（予定 ${nextStepNotifyDate.slice(5).replace('-', '/')} / 1段下げ）`
                : '（1段下げ）'}
            </span>
          )}

          {fearBypass && !isBlocked && fearBypassReason && (
            <span
              style={{
                fontSize: 10,
                fontWeight: 600,
                color: '#c2410c',
              }}
            >
              （{fearBypassReason}）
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
        {(() => {
          const suggestion = allStepsDone
            ? computeClientActionSuggestion(verdict, gates, priceZone, isBlocked, gateReasons, technicalSignals, true)
            : actionSuggestion ||
              computeClientActionSuggestion(verdict, gates, priceZone, isBlocked, gateReasons, technicalSignals, false);
          if (!suggestion) return null;
          const isBuyAction =
            !isBlocked &&
            !allStepsDone &&
            (priceZone === 'IN_ZONE' || (priceZone === 'NEAR_ZONE' && !(technicalSignals || []).some((s) => s.kind === 'BEAR') && (technicalSignals || []).some((s) => s.kind === 'BULL')));
          return (
            <div
              style={{
                fontSize: 11,
                fontWeight: 700,
                padding: '4px 8px',
                borderRadius: 6,
                background: isBlocked ? '#fef2f2' : isBuyAction ? '#f0fdf4' : '#f8fafc',
                color: isBlocked ? '#991b1b' : isBuyAction ? '#166534' : '#334155',
                border: `1px solid ${isBlocked ? '#fecaca' : isBuyAction ? '#bbf7d0' : '#e2e8f0'}`,
              }}
            >
              💡 アクション提案: {suggestion}
            </div>
          );
        })()}
        {technicalSignals && technicalSignals.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 10, fontWeight: 700, color: '#64748b' }}>テクニカル:</span>
            {technicalSignals.map((sig, i) => {
              const isBull = sig.kind === 'BULL';
              const isBear = sig.kind === 'BEAR';
              return (
                <span
                  key={`${sig.name}_${i}`}
                  style={{
                    fontSize: 10,
                    fontWeight: 700,
                    padding: '1px 7px',
                    borderRadius: 999,
                    background: isBull ? '#ecfdf5' : isBear ? '#fef2f2' : '#eff6ff',
                    color: isBull ? '#047857' : isBear ? '#b91c1c' : '#1d4ed8',
                    border: `1px solid ${isBull ? '#a7f3d0' : isBear ? '#fecaca' : '#bfdbfe'}`,
                  }}
                >
                  {isBull ? '📈' : isBear ? '⚠️' : '🔎'} {sig.name}
                </span>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // Legacy fallback for older 100-point reports
  if (typeof score !== 'number' && !breakdown) return null;
  const safeBreakdown = breakdown ?? undefined;

  const bypassActive = isFearBypassEffective(safeBreakdown, fearBypass);
  const detectedReasons = detectGateReasons(safeBreakdown, gateBlocked, gateReasons, fearBypass);
  const isBlocked = detectedReasons.length > 0;
  const rawTotal =
    typeof score === 'number'
      ? score
      : SCORE_AXES.reduce((acc, ax) => acc + (safeBreakdown?.[ax.key] ?? 0), 0);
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
