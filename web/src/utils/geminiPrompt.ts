import { NewWatchCandidate } from '../types';

export const GEMINI_WEB_APP_URL = 'https://gemini.google.com/app';

/** Build a deep-dive Japanese prompt for asking Gemini about a proposed Watch candidate. */
export function buildWatchCandidateGeminiPrompt(
  cand: NewWatchCandidate,
  reportDate?: string,
): string {
  const ticker = `${cand.symbol}:${cand.market}`;
  const lines: string[] = [
    '以下の Watch 候補銘柄について、中長期投資（3〜6ヶ月〜2〜3年・押し目分割買い）の観点で深掘り調査をしてください。',
    '',
    '【対象銘柄】',
    `${cand.name} (${ticker})`,
  ];

  if (reportDate) {
    lines.push(`【レポート日付】${reportDate}`);
  }
  if (cand.targetHorizon) {
    lines.push(`【AI 提示の狙い目・スパン】${cand.targetHorizon}`);
  }
  if (cand.targetPrice) {
    lines.push(`【AI 提示の目標株価】${cand.targetPrice}`);
  }
  if (cand.growthScenario) {
    lines.push(`【AI 提示の成長シナリオ】${cand.growthScenario}`);
  }
  if (cand.reason) {
    lines.push(`【AI 提案理由】${cand.reason}`);
  }

  lines.push(
    '',
    '【確認したいこと】',
    '1. 事業競争力（モート）・直近決算の業績トレンドと、今後2〜3年で何がどう伸びるか（具体的な成長シナリオ）',
    `2. 現在の株価バリュエーション、中長期の目標株価（アップサイド%）と狙い目価格帯（${cand.targetHorizon || '中長期目線'}）の妥当性`,
    '3. 最大の下振れリスク・反証シナリオ（何が起きたら投資前提が崩れるか）',
    '4. 分割エントリーするなら何の指標・イベント（決算・金利・需給）を見て何回に分けて買うべきか',
    '5. 今すぐ Watch 登録すべきか、見送り（または既存 Watch との比較で優先度）をどう判断するか',
  );

  return lines.join('\n');
}
