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

export const SCORE_AXES: { key: keyof ScoreBreakdown; label: string; max: number }[] = [
  { key: 'price', label: '価格', max: 30 },
  { key: 'timing', label: '時期', max: 15 },
  { key: 'technical', label: 'チャート', max: 20 },
  { key: 'event', label: 'イベント', max: 15 },
  { key: 'fundamental', label: '前提', max: 20 },
];

export function scoreColorMeta(score: number): { bg: string; color: string; border: string; tierLabel: string } {
  if (score >= 70) {
    return { bg: '#dcfce7', color: '#166534', border: '#86efac', tierLabel: '買い好機ライン達成 (70+)' };
  }
  if (score >= 55) {
    return { bg: '#fef3c7', color: '#92400e', border: '#fde68a', tierLabel: 'あと一歩で買い時 (55〜69)' };
  }
  return { bg: '#f1f5f9', color: '#475569', border: '#cbd5e1', tierLabel: '待機圏 (54以下)' };
}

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
    case 'TRIM':
    case 'ABORT':
      return { label: `⛔ 買いNG・縮小/撤退警戒 (${verdict.toUpperCase()})`, bg: '#fee2e2', color: '#991b1b', border: '#fca5a5' };
    case 'DROP':
      return { label: '🗑️ 候補削除検討 (DROP)', bg: '#fee2e2', color: '#991b1b', border: '#fca5a5' };
    default:
      return { label: `✋ 様子見・まだ買わない (${verdict.toUpperCase()})`, bg: '#fef3c7', color: '#92400e', border: '#fde68a' };
  }
}
