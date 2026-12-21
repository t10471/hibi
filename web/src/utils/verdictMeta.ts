import { ActionVerdict, ScenarioStatus, ScoreBreakdown, StockScenario } from '../types';

export function effectiveStatus(sc: Pick<StockScenario, 'status' | 'steps'>): ScenarioStatus {
  if (sc.status === 'ARCHIVED') {
    return 'ARCHIVED';
  }
  if (sc.status === 'HOLDING' || sc.steps?.some((s) => s.isDone)) {
    return 'HOLDING';
  }
  return 'WATCH';
}

export const SCORE_AXES: {
  key: keyof ScoreBreakdown;
  label: string;
  max: number;
  gateThreshold?: number;
  question: string;
  high: string;
  mid: string;
  low: string;
}[] = [
  {
    key: 'price',
    label: '価格',
    max: 30,
    question: '目標買値からの乖離はどのくらい？',
    high: '24〜30点：目標買値以下（0%以下〜下限圏内）',
    mid: '18〜23点：目標買値から +0.1%〜+3.0% 以内',
    low: '0〜17点：目標買値から +3.0%超（割高・高値追い圏）',
  },
  {
    key: 'timing',
    label: '時期',
    max: 15,
    question: '予定スケジュール・時間分散は守れている？',
    high: '12〜15点：予定時期到達かつ前回購入から14日以上経過（第1回は制限なし）',
    mid: '9〜11点：予定の1〜7日前、または前回購入から7〜13日経過',
    low: '0〜8点：予定の8日以上前のフライング、または前回から7日未満の連続買い',
  },
  {
    key: 'technical',
    label: 'チャート',
    max: 20,
    gateThreshold: 9,
    question: '下げ止まりの定量シグナルが出ている？',
    high: '15〜20点：5日移動平均線（5DMA）を上抜け＋3営業日以上安値を割らず陽線',
    mid: '10〜14点：5DMA付近のもみ合い、または直近2〜3営業日連続で安値更新なし',
    low: '0〜9点（🚫 即見送りゲート）：当日〜前日に直近安値を更新中の急落直後',
  },
  {
    key: 'event',
    label: 'イベント',
    max: 15,
    gateThreshold: 5,
    question: '数日以内に個別決算や売り出しの予定はない？',
    high: '12〜15点：今後7営業日以内にその企業の決算・大口売り出し等なし',
    mid: '6〜11点：4〜7営業日後に個別予定、または1〜2週先にFOMC・雇用統計等（定例マクロのみで即見送りにしない）',
    low: '0〜5点（🚫 即見送りゲート）：3営業日以内に個別決算や大口株売り出し（ロックアップ解除等）あり',
  },
  {
    key: 'fundamental',
    label: '前提',
    max: 20,
    gateThreshold: 10,
    question: '業績や成長ストーリーは数字で維持できている？',
    high: '16〜20点：直近決算で売上/EPSが予想以上または前年比成長継続＋ガイダンス維持',
    mid: '11〜15点：業績は概ね想定内だが軽微な懸念（目標株価引き下げ1件等）が混在',
    low: '0〜10点（🚫 即見送りゲート）：通期ガイダンス下方修正・赤字転落・前提崩壊',
  },
];

export const SCORING_TIERS = [
  {
    range: '70〜100点',
    label: '🚀 本買い好機（BUY / ADD）',
    detail: 'ゲート全通過＋価格・チャートのバランス良好。1回分の予定額で購入可（通知対象）',
    bg: '#dcfce7',
    color: '#166534',
    border: '#86efac',
  },
  {
    range: '60〜69点',
    label: '🌱 お試し買い圏（BUY / ADD・少額打診）',
    detail: 'ゲート全通過。価格とチャートのトレードオフを踏まえ、予定枠の半分程度の少額打診可（通知対象）',
    bg: '#e0f2fe',
    color: '#0369a1',
    border: '#7dd3fc',
  },
  {
    range: '0〜59点 / ゲートNG',
    label: '✋ 様子見・見送り（WATCH / HOLD）',
    detail: '即見送りゲートに該当、または +3%超の割高・時期尚早などで基準未満',
    bg: '#f1f5f9',
    color: '#475569',
    border: '#cbd5e1',
  },
];

export const GATE_CONDITIONS = [
  { axis: '前提（0〜10点）', desc: '通期ガイダンス下方修正・業績悪化などで投資ストーリーが崩壊している（バイパス不可）' },
  { axis: 'イベント（0〜5点）', desc: '3営業日以内にその企業の決算発表や大口株売り出し（ロックアップ解除等）がある（バイパス不可）' },
  {
    axis: 'チャート（0〜9点）',
    desc: '当日〜前日に直近安値を更新中の急落直後で下げ止まり未確認（※Extreme Fear連れ安バイパス成立時のみ解除可）',
  },
];

export const SCORING_SAFETY_CAP_NOTE =
  '上記3つの「即見送りゲート条件」のいずれか1つでも当てはまる場合は、他の点数がどれだけ高くても合計点を上限 59点に抑え、無条件で見送り（WATCH / HOLD 等）にします。ただし例外として、①市場全体が Extreme Fear（25以下） ②Fearの理由が明確かつ対象企業に無関係な連れ安 ③前提16点以上 ④価格24点以上（目標買値以下）の4条件をすべて満たす場合のみ、チャートゲートを解除して逆張りエントリー（70点以上で本買い可）を許可します。';

export function isFearBypassEffective(breakdown?: ScoreBreakdown, fearBypass?: boolean): boolean {
  if (!fearBypass || !breakdown) return false;
  const fundOk = typeof breakdown.fundamental === 'number' && breakdown.fundamental >= 16;
  const priceOk = typeof breakdown.price === 'number' && breakdown.price >= 24;
  const eventOk = !(typeof breakdown.event === 'number' && breakdown.event <= 5);
  const techLow = typeof breakdown.technical === 'number' && breakdown.technical <= 9;
  return fundOk && priceOk && eventOk && techLow;
}

export function detectGateReasons(
  breakdown?: ScoreBreakdown,
  explicitBlocked?: boolean,
  explicitReasons?: string[],
  fearBypass?: boolean,
): string[] {
  if (explicitReasons && explicitReasons.length > 0) return explicitReasons;
  const reasons: string[] = [];
  if (breakdown) {
    if (typeof breakdown.fundamental === 'number' && breakdown.fundamental <= 10) {
      reasons.push(`前提崩壊 (前提 ${breakdown.fundamental}/20)`);
    }
    if (typeof breakdown.event === 'number' && breakdown.event <= 5) {
      reasons.push(`重要イベント直前 (イベント ${breakdown.event}/15)`);
    }
    if (
      typeof breakdown.technical === 'number' &&
      breakdown.technical <= 9 &&
      !isFearBypassEffective(breakdown, fearBypass)
    ) {
      reasons.push(`下げ止まり未確認 (チャート ${breakdown.technical}/20)`);
    }
  }
  if (reasons.length === 0 && explicitBlocked) {
    reasons.push('ゲート条件に該当');
  }
  return reasons;
}

export function isFullBuyOpportunity(sc: StockScenario): boolean {
  if (effectiveStatus(sc) === 'ARCHIVED') return false;
  const gateReasons = detectGateReasons(
    sc.latestScoreBreakdown ?? undefined,
    sc.latestGateBlocked,
    sc.latestGateReasons,
    sc.latestFearBypass,
  );
  if (gateReasons.length > 0) return false;
  if (sc.latestGates) return sc.latestEntryTier === 'FULL';
  if (typeof sc.latestScore === 'number') return sc.latestScore >= 70;
  if (sc.latestEntryTier === 'FULL') return true;
  const v = (sc.latestVerdict || '').toUpperCase();
  return v === 'BUY' || v === 'ADD' || v === 'GO';
}

export function isBuyOpportunity(sc: StockScenario): boolean {
  if (effectiveStatus(sc) === 'ARCHIVED') return false;
  const gateReasons = detectGateReasons(
    sc.latestScoreBreakdown ?? undefined,
    sc.latestGateBlocked,
    sc.latestGateReasons,
    sc.latestFearBypass,
  );
  if (gateReasons.length > 0) return false;
  if (sc.latestGates) {
    return sc.latestEntryTier === 'FULL' || sc.latestEntryTier === 'TRIAL';
  }
  const v = (sc.latestVerdict || '').toUpperCase();
  if (v === 'BUY' || v === 'ADD' || v === 'GO') return true;
  if (typeof sc.latestScore === 'number' && sc.latestScore >= 60) return true;
  return false;
}

export function scoreColorMeta(
  score: number,
  gateBlocked = false,
): { bg: string; color: string; border: string; tierLabel: string } {
  if (gateBlocked) {
    return { bg: '#fee2e2', color: '#991b1b', border: '#fca5a5', tierLabel: '🚫 ゲートNG（無条件見送り）' };
  }
  if (score >= 70) {
    return { bg: '#dcfce7', color: '#166534', border: '#86efac', tierLabel: '🚀 本買い好機 (70点+)' };
  }
  if (score >= 60) {
    return { bg: '#e0f2fe', color: '#0369a1', border: '#7dd3fc', tierLabel: '🌱 お試し買い圏 (60〜69点)' };
  }
  return { bg: '#f1f5f9', color: '#475569', border: '#cbd5e1', tierLabel: '✋ 様子見圏 (59点以下)' };
}

export function extractCurrentPrice(explicitPrice?: string, oneLiner?: string): string {
  const trimmed = (explicitPrice || '').trim();
  if (trimmed) return trimmed;
  const m = (oneLiner || '').match(
    /現在(?:値|株価)?[:：]?\s*([¥$]?[0-9,]+(?:\.[0-9]+)?\s*(?:円|ドル|USD)?(?:\s*\([+-]?[0-9.]+%\))?)/
  );
  return m ? m[1].trim() : '';
}

// Removed duplicate scoreColorMeta above if still present — clean check below

export function statusMeta(status: ScenarioStatus): { label: string; bg: string; color: string } {
  switch (status) {
    case 'HOLDING':
      return { label: '💼 保有中', bg: '#dcfce7', color: '#166534' };
    case 'ARCHIVED':
      return { label: '📦 見送り・完了', bg: '#f1f5f9', color: '#64748b' };
    default:
      return { label: '👀 注目・様子見', bg: '#dbeafe', color: '#1e40af' };
  }
}

export function verdictBadgeMeta(verdict: ActionVerdict | string): {
  label: string;
  bg: string;
  color: string;
  border: string;
} {
  switch (verdict.toUpperCase()) {
    case 'ADD':
      return { label: '➕ 買い増し好機 (ADD)', bg: '#dcfce7', color: '#166534', border: '#86efac' };
    case 'BUY':
    case 'GO':
      return { label: `🚀 購入好機 (${verdict.toUpperCase()})`, bg: '#dcfce7', color: '#166534', border: '#86efac' };
    case 'HOLD':
      return { label: '💼 保有継続 (HOLD)', bg: '#e0f2fe', color: '#0369a1', border: '#7dd3fc' };
    case 'SELL':
      return { label: '🚨 撤退売り推奨 (SELL)', bg: '#fee2e2', color: '#991b1b', border: '#ef4444' };
    case 'TRIM':
      return { label: '💰 一部利確・縮小検討 (TRIM)', bg: '#ffedd5', color: '#9a3412', border: '#fdba74' };
    case 'ABORT':
      return { label: '⛔ 買いNG・撤退警戒 (ABORT)', bg: '#fee2e2', color: '#991b1b', border: '#fca5a5' };
    case 'DROP':
      return { label: '📦 Watch除外提案 (DROP)', bg: '#fee2e2', color: '#991b1b', border: '#fca5a5' };
    default:
      return { label: `✋ 様子見・まだ買わない (${verdict.toUpperCase()})`, bg: '#fef3c7', color: '#92400e', border: '#fde68a' };
  }
}
