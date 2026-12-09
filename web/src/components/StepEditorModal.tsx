import { useMemo, useState } from 'react';
import { BuyStep, StockScenario } from '../types';

export interface ScenarioPlanPatch {
  targetPrice: string;
  growthScenario: string;
  steps: BuyStep[];
}

interface StepEditorModalProps {
  scenario: StockScenario;
  onSave: (patch: ScenarioPlanPatch) => Promise<void>;
  onClose: () => void;
}

function todayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

interface ParsedPlanJson {
  steps: BuyStep[];
  targetPrice?: string;
  growthScenario?: string;
}

function parsePlanFromJson(raw: string): ParsedPlanJson {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error('JSONが空です');

  // Extract fenced ```json ... ``` if present
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  let jsonText = fenceMatch ? fenceMatch[1].trim() : trimmed;

  // Fallback: locate first [ or { and last ] or }
  if (!jsonText.startsWith('[') && !jsonText.startsWith('{')) {
    const firstBrace = jsonText.indexOf('{');
    const firstBracket = jsonText.indexOf('[');
    const start =
      firstBrace === -1
        ? firstBracket
        : firstBracket === -1
        ? firstBrace
        : Math.min(firstBrace, firstBracket);
    if (start >= 0) {
      const endChar = jsonText[start] === '[' ? ']' : '}';
      const end = jsonText.lastIndexOf(endChar);
      if (end > start) {
        jsonText = jsonText.slice(start, end + 1);
      }
    }
  }

  // Strip trailing commas
  jsonText = jsonText.replace(/,\s*([}\]])/g, '$1');

  const parsed = JSON.parse(jsonText);
  const arr: any[] = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.steps)
    ? parsed.steps
    : [];

  const targetPrice = typeof parsed?.targetPrice === 'string' ? parsed.targetPrice.trim() : undefined;
  const growthScenario = typeof parsed?.growthScenario === 'string' ? parsed.growthScenario.trim() : undefined;

  if (arr.length === 0 && !targetPrice && !growthScenario) {
    throw new Error('有効な steps 配列、targetPrice、または growthScenario が見つかりませんでした');
  }

  const steps = arr.map((item, idx) => ({
    step: idx + 1,
    period: String(item?.period ?? '').trim(),
    notifyDate: String(item?.notifyDate ?? '').trim(),
    ratio: String(item?.ratio ?? '').trim(),
    aim: String(item?.aim ?? '').trim(),
    condition: String(item?.condition ?? '').trim(),
    isDone: Boolean(item?.isDone),
    isNotified: Boolean(item?.isNotified),
  }));

  return { steps, targetPrice, growthScenario };
}

export function buildGeminiStepsPrompt(sc: StockScenario): string {
  const allSteps = (sc.steps || []).map((s, idx) => ({
    step: idx + 1,
    period: s.period,
    notifyDate: s.notifyDate,
    ratio: s.ratio,
    aim: s.aim,
    condition: s.condition,
    isDone: Boolean(s.isDone),
  }));
  const doneSteps = allSteps.filter((s) => s.isDone);
  const pendingSteps = allSteps.filter((s) => !s.isDone);
  const donePct = doneSteps.reduce((sum, s) => {
    const m = (s.ratio || '').match(/(\d+(?:\.\d+)?)/);
    return sum + (m ? parseFloat(m[1]) : 0);
  }, 0);
  const remainingPct = donePct > 0 && donePct < 100 ? Math.round((100 - donePct) * 10) / 10 : null;
  const today = todayIso();

  if (doneSteps.length > 0) {
    return [
      `以下の銘柄について、**すでに購入済みのステップは変更せず維持し、残りの「未購入ステップ」だけ**を見直したいです。`,
      `未購入分を少額打診から入る形や、押し目・イベント通過後の買い増し配分に組み替えるための JSON を生成してください。`,
      ``,
      `## 対象銘柄`,
      `- 銘柄名: ${sc.name} (${sc.symbol}:${sc.market})`,
      `- 狙い目・投資期間: ${sc.targetHorizon || '未設定'}`,
      `- 目標株価: ${sc.targetPrice || '未設定（最新業績・バリュエーションから2〜3年目標株価とアップサイド%を提案してください）'}`,
      `- 成長シナリオ: ${sc.growthScenario || '未設定（2〜3年で何がどう伸びて目標株価に届くかを1〜2文で提案してください）'}`,
      `- 現在株価: ${sc.latestPrice || '最新を検索して確認'}`,
      sc.latestVerdictReason ? `- 直近AI診断: ${sc.latestVerdictReason}` : '',
      `- 本日日付: ${today}`,
      ``,
      `## 🔒 購入済みステップ（固定・変更不可 / 合計 ${donePct}%）`,
      '```json',
      JSON.stringify(doneSteps, null, 2),
      '```',
      ``,
      `## ✏️ 見直し対象の未購入ステップ（${remainingPct !== null ? `残り ${remainingPct}%` : '残り枠'}）`,
      '```json',
      JSON.stringify(pendingSteps, null, 2),
      '```',
      ``,
      `## 変更したい方針（必要に応じて書き換えてください）`,
      `- 例: 未購入分${remainingPct !== null ? `（残り${remainingPct}%）` : ''}のうち、まず少額（15%程度）を打診買いに回し、残りをイベント通過後・押し目に配分したい`,
      ``,
      `## 出力形式ルール（厳守）`,
      `購入済みステップはアプリ側で自動保持するため、**目標株価 (\`targetPrice\`)・成長シナリオ (\`growthScenario\`)・新しく入れ替える「未購入ステップのみ」**を以下の JSON 形式で \`\`\`json ... \`\`\` として出力してください：`,
      '```json',
      `{`,
      `  "targetPrice": "例: $550〜$600 (+30% / 2〜3年)",`,
      `  "growthScenario": "例: 主力製品の導入加速とリカーリング収益+18%成長でEPS拡大、PER再評価で目標到達",`,
      `  "steps": [`,
      `    {`,
      `      "step": ${doneSteps.length + 1},`,
      `      "period": "例: 2026年12月上旬（少額打診）",`,
      `      "notifyDate": "${today}",`,
      `      "ratio": "15%",`,
      `      "aim": "お試し買い圏での少額買い増し",`,
      `      "condition": "例: 現在値付近または押し目で少額打診",`,
      `      "isDone": false`,
      `    }`,
      `  ]`,
      `}`,
      '```',
    ]
      .filter((line) => line !== undefined)
      .join('\n');
  }

  return [
    `以下の銘柄の「分割購入スケジュール（steps）」を見直したいです。`,
    `少額のお試し打診（例: 15%〜20%）から入るパターンや、押し目・イベント通過後の買い増し配分に変更するため、更新後の JSON を生成してください。`,
    ``,
    `## 対象銘柄`,
    `- 銘柄名: ${sc.name} (${sc.symbol}:${sc.market})`,
    `- 狙い目・投資期間: ${sc.targetHorizon || '未設定'}`,
    `- 目標株価: ${sc.targetPrice || '未設定（最新業績・バリュエーションから2〜3年目標株価とアップサイド%を提案してください）'}`,
    `- 成長シナリオ: ${sc.growthScenario || '未設定（2〜3年で何がどう伸びて目標株価に届くかを1〜2文で提案してください）'}`,
    `- 現在株価: ${sc.latestPrice || '最新を検索して確認'}`,
    sc.latestVerdictReason ? `- 直近AI診断: ${sc.latestVerdictReason}` : '',
    `- 本日日付: ${today}`,
    ``,
    `## 現在の分割購入ステップ`,
    '```json',
    JSON.stringify(allSteps, null, 2),
    '```',
    ``,
    `## 変更したい方針（必要に応じて書き換えてください）`,
    `- 例: 今回はお試し買い圏なので、第1回を「20%（少額打診）」で先頭に追加し、残りを第2回・第3回に配分して合計100%にしたい`,
    ``,
    `## 出力形式ルール（厳守）`,
    `最後に必ず以下の JSON 形式（目標株価・成長シナリオ・steps）だけを \`\`\`json ... \`\`\` で出力してください（アプリへそのまま貼り付けて取り込みます）：`,
    '```json',
    `{`,
    `  "targetPrice": "例: $550〜$600 (+30% / 2〜3年)",`,
    `  "growthScenario": "例: 主力製品の導入加速とリカーリング収益+18%成長でEPS拡大、PER再評価で目標到達",`,
    `  "steps": [`,
    `    {`,
    `      "step": 1,`,
    `      "period": "例: 2026年12月上旬（少額打診）",`,
    `      "notifyDate": "${today}",`,
    `      "ratio": "20%",`,
    `      "aim": "お試し買い圏での初回少額エントリー",`,
    `      "condition": "例: 575〜595円付近で指値・少額打診",`,
    `      "isDone": false`,
    `    }`,
    `  ]`,
    `}`,
    '```',
  ]
    .filter((line) => line !== undefined)
    .join('\n');
}

export function StepEditorModal({ scenario, onSave, onClose }: StepEditorModalProps) {
  const [targetPrice, setTargetPrice] = useState(scenario.targetPrice || '');
  const [growthScenario, setGrowthScenario] = useState(scenario.growthScenario || '');
  const [steps, setSteps] = useState<BuyStep[]>(() =>
    (scenario.steps || []).map((s, idx) => ({
      ...s,
      step: idx + 1,
      isDone: Boolean(s.isDone),
      isNotified: Boolean(s.isNotified),
    })),
  );
  const [jsonInput, setJsonInput] = useState('');
  const [keepDoneOnImport, setKeepDoneOnImport] = useState(true);
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [jsonSuccess, setJsonSuccess] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);

  const doneCount = useMemo(() => steps.filter((s) => s.isDone).length, [steps]);

  const totalRatioPct = useMemo(() => {
    let sum = 0;
    let found = false;
    steps.forEach((s) => {
      const m = (s.ratio || '').match(/(\d+(?:\.\d+)?)/);
      if (m) {
        sum += parseFloat(m[1]);
        found = true;
      }
    });
    return found ? Math.round(sum * 10) / 10 : null;
  }, [steps]);

  const updateField = <K extends keyof BuyStep>(idx: number, key: K, val: BuyStep[K]) => {
    setSteps((prev) => prev.map((s, i) => (i === idx ? { ...s, [key]: val } : s)));
  };

  const handleAddStep = () => {
    setSteps((prev) => [
      ...prev,
      {
        step: prev.length + 1,
        period: '',
        notifyDate: todayIso(),
        ratio: '20%',
        aim: '',
        condition: '',
        isDone: false,
        isNotified: false,
      },
    ]);
  };

  const handlePrependTrialStep = () => {
    const doneSteps = steps.filter((s) => s.isDone);
    const pendingSteps = steps.filter((s) => !s.isDone);
    const trialStep: BuyStep = {
      step: doneSteps.length + 1,
      period: '本日〜今週（少額打診）',
      notifyDate: todayIso(),
      ratio: doneSteps.length > 0 ? '15%' : '20%',
      aim: doneSteps.length > 0 ? 'お試し買い圏での少額買い増し' : 'お試し買い圏での少額エントリー',
      condition: scenario.latestPrice ? `現在値（${scenario.latestPrice}）付近で少額打診` : '目標帯付近で少額打診',
      isDone: false,
      isNotified: false,
    };
    setSteps([...doneSteps, trialStep, ...pendingSteps].map((s, i) => ({ ...s, step: i + 1 })));
  };

  const handleRemoveStep = (idx: number) => {
    setSteps((prev) => prev.filter((_, i) => i !== idx).map((s, i) => ({ ...s, step: i + 1 })));
  };

  const handleCopyPrompt = async () => {
    const prompt = buildGeminiStepsPrompt({ ...scenario, targetPrice, growthScenario, steps });
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      alert('クリップボードへのコピーに失敗しました。');
    }
  };

  const handleApplyJson = () => {
    try {
      const parsed = parsePlanFromJson(jsonInput);
      const updatedParts: string[] = [];
      if (parsed.targetPrice) {
        setTargetPrice(parsed.targetPrice);
        updatedParts.push('目標株価');
      }
      if (parsed.growthScenario) {
        setGrowthScenario(parsed.growthScenario);
        updatedParts.push('成長シナリオ');
      }
      if (parsed.steps.length > 0) {
        const existingDone = steps.filter((s) => s.isDone);
        if (keepDoneOnImport && existingDone.length > 0) {
          const incomingPending = parsed.steps.filter((s) => !s.isDone);
          const nextPending = incomingPending.length > 0 ? incomingPending : parsed.steps;
          const merged = [...existingDone, ...nextPending].map((s, i) => ({
            ...s,
            step: i + 1,
          }));
          setSteps(merged);
          updatedParts.push(`購入済${existingDone.length}件維持＋未購入${nextPending.length}件`);
        } else {
          setSteps(parsed.steps);
          updatedParts.push(`ステップ${parsed.steps.length}件`);
        }
      }
      setJsonError(null);
      setJsonSuccess(`✅ ${updatedParts.join('・')}を反映しました（下の内容を確認して「保存」）`);
    } catch (err: any) {
      setJsonSuccess(null);
      setJsonError(err?.message || 'JSONの解析に失敗しました');
    }
  };

  const handleSubmit = async () => {
    if (steps.length === 0) {
      alert('最低1つのステップを設定してください。');
      return;
    }
    setSaving(true);
    try {
      const normalized = steps.map((s, i) => ({
        step: i + 1,
        period: s.period.trim(),
        notifyDate: s.notifyDate.trim(),
        ratio: s.ratio.trim() || '-',
        aim: s.aim.trim(),
        condition: s.condition.trim(),
        isDone: Boolean(s.isDone),
        isNotified: Boolean(s.isNotified),
      }));
      await onSave({
        targetPrice: targetPrice.trim(),
        growthScenario: growthScenario.trim(),
        steps: normalized,
      });
      onClose();
    } catch (err: any) {
      alert(`保存に失敗しました: ${err?.message || err}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15, 23, 42, 0.5)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        zIndex: 1000,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: '#fff',
          borderRadius: 12,
          padding: 20,
          width: '100%',
          maxWidth: 760,
          maxHeight: '90vh',
          overflowY: 'auto',
          boxShadow: '0 20px 50px rgba(0,0,0,0.22)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 8 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 16 }}>✏️ 分割購入スケジュールを編集（{scenario.name}）</h3>
            <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>
              少額打診の追加や比率・時期の変更を手動または Gemini JSON で反映できます
              {totalRatioPct !== null && (
                <span
                  style={{
                    marginLeft: 8,
                    fontWeight: 'bold',
                    color: totalRatioPct === 100 ? '#15803d' : '#d97706',
                  }}
                >
                  （比率合計: {totalRatioPct}%）
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ background: 'none', border: 'none', fontSize: 18, cursor: 'pointer', color: '#64748b' }}
          >
            ✕
          </button>
        </div>

        {/* Gemini JSON 連携ブロック */}
        <div
          style={{
            background: '#f5f3ff',
            border: '1px solid #ddd6fe',
            borderRadius: 8,
            padding: 12,
            marginBottom: 14,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
            <span style={{ fontSize: 12, fontWeight: 'bold', color: '#5b21b6' }}>
              🤖 Gemini で分割プランを作り直して JSON で取り込む
            </span>
            <button
              type="button"
              onClick={handleCopyPrompt}
              style={{
                background: copied ? '#16a34a' : '#6d28d9',
                color: '#fff',
                border: 'none',
                borderRadius: 6,
                padding: '5px 10px',
                fontSize: 11,
                fontWeight: 'bold',
                cursor: 'pointer',
              }}
            >
              {copied ? '✅ プロンプトをコピーしました' : '📋 Gemini用プロンプトをコピー'}
            </button>
          </div>
          <textarea
            value={jsonInput}
            onChange={(e) => {
              setJsonInput(e.target.value);
              if (jsonError) setJsonError(null);
            }}
            placeholder='Gemini が返した {"steps": [...]} または [...] のJSONを貼り付け...'
            rows={3}
            style={{
              width: '100%',
              boxSizing: 'border-box',
              fontSize: 12,
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              padding: 8,
              borderRadius: 6,
              border: '1px solid #c4b5fd',
              background: '#fff',
            }}
          />
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
            <div style={{ fontSize: 11, display: 'flex', flexDirection: 'column', gap: 4 }}>
              {doneCount > 0 && (
                <label style={{ display: 'flex', alignItems: 'center', gap: 5, color: '#166534', fontWeight: 600, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={keepDoneOnImport}
                    onChange={(e) => setKeepDoneOnImport(e.target.checked)}
                  />
                  🔒 購入済ステップ（{doneCount}件）は維持して未購入分だけ更新
                </label>
              )}
              {jsonError && <span style={{ color: '#dc2626', fontWeight: 'bold' }}>⚠️ {jsonError}</span>}
              {jsonSuccess && <span style={{ color: '#15803d', fontWeight: 'bold' }}>{jsonSuccess}</span>}
            </div>
            <button
              type="button"
              onClick={handleApplyJson}
              disabled={!jsonInput.trim()}
              style={{
                background: jsonInput.trim() ? '#4f46e5' : '#cbd5e1',
                color: '#fff',
                border: 'none',
                borderRadius: 6,
                padding: '5px 12px',
                fontSize: 11,
                fontWeight: 'bold',
                cursor: jsonInput.trim() ? 'pointer' : 'not-allowed',
              }}
            >
              {keepDoneOnImport && doneCount > 0 ? '未購入分のみ反映' : 'JSONをフォームに反映'}
            </button>
          </div>
        </div>

        {/* 目標株価・成長シナリオ編集ブロック */}
        <div
          style={{
            background: '#f0fdf4',
            border: '1px solid #bbf7d0',
            borderRadius: 8,
            padding: 12,
            marginBottom: 14,
            display: 'grid',
            gap: 8,
          }}
        >
          <div>
            <div style={{ fontSize: 11, fontWeight: 'bold', color: '#166534', marginBottom: 3 }}>
              🎯 目標株価・上昇余地（例: $550〜$600 (+30% / 2〜3年)）
            </div>
            <input
              type="text"
              value={targetPrice}
              onChange={(e) => setTargetPrice(e.target.value)}
              placeholder="例: $550〜$600（現在値比+30% / 2〜3年）"
              style={{ width: '100%', boxSizing: 'border-box', padding: '6px 9px', fontSize: 12, borderRadius: 6, border: '1px solid #86efac', background: '#fff' }}
            />
          </div>
          <div>
            <div style={{ fontSize: 11, fontWeight: 'bold', color: '#166534', marginBottom: 3 }}>
              📈 成長シナリオ（今後2〜3年で何がどう伸びて目標株価に届くか）
            </div>
            <textarea
              value={growthScenario}
              onChange={(e) => setGrowthScenario(e.target.value)}
              placeholder="例: da Vinci 5 の病院導入加速と消耗品・保守のリカーリング収益（+15〜20%成長）でEPS拡大、PER40倍回帰で$550〜$600を目指す"
              rows={2}
              style={{ width: '100%', boxSizing: 'border-box', padding: '6px 9px', fontSize: 12, borderRadius: 6, border: '1px solid #86efac', background: '#fff' }}
            />
          </div>
        </div>

        {/* クイック操作バー */}
        <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={handlePrependTrialStep}
            style={{
              background: '#e0f2fe',
              color: '#0369a1',
              border: '1px solid #7dd3fc',
              borderRadius: 6,
              padding: '5px 10px',
              fontSize: 12,
              fontWeight: 'bold',
              cursor: 'pointer',
            }}
          >
            {doneCount > 0 ? '🌱 未購入の先頭に少額打診(15%)を追加' : '🌱 先頭に少額打診(20%)を追加'}
          </button>
          <button
            type="button"
            onClick={handleAddStep}
            style={{
              background: '#f1f5f9',
              color: '#334155',
              border: '1px solid #cbd5e1',
              borderRadius: 6,
              padding: '5px 10px',
              fontSize: 12,
              fontWeight: 'bold',
              cursor: 'pointer',
            }}
          >
            ＋ 末尾にステップを追加
          </button>
        </div>

        {/* 各ステップ編集カード */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {steps.map((s, idx) => (
            <div
              key={idx}
              style={{
                border: `1px solid ${s.isDone ? '#86efac' : '#e2e8f0'}`,
                background: s.isDone ? '#f0fdf4' : '#f8fafc',
                borderRadius: 8,
                padding: 12,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <strong style={{ fontSize: 13, color: '#1e293b' }}>第{idx + 1}回</strong>
                  <label style={{ fontSize: 12, color: '#334155', display: 'flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={Boolean(s.isDone)}
                      onChange={(e) => updateField(idx, 'isDone', e.target.checked)}
                    />
                    購入済
                  </label>
                </div>
                {steps.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleRemoveStep(idx)}
                    style={{
                      background: '#fef2f2',
                      color: '#dc2626',
                      border: '1px solid #fecaca',
                      borderRadius: 4,
                      padding: '2px 8px',
                      fontSize: 11,
                      cursor: 'pointer',
                    }}
                  >
                    削除
                  </button>
                )}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '100px 145px 1fr', gap: 8, marginBottom: 8 }}>
                <div>
                  <div style={{ fontSize: 11, color: '#64748b', marginBottom: 2 }}>比率</div>
                  <input
                    type="text"
                    value={s.ratio}
                    onChange={(e) => updateField(idx, 'ratio', e.target.value)}
                    placeholder="20%"
                    style={{ width: '100%', boxSizing: 'border-box', padding: '5px 8px', fontSize: 12, borderRadius: 4, border: '1px solid #cbd5e1' }}
                  />
                </div>
                <div>
                  <div style={{ fontSize: 11, color: '#64748b', marginBottom: 2 }}>通知日</div>
                  <input
                    type="date"
                    value={s.notifyDate}
                    onChange={(e) => updateField(idx, 'notifyDate', e.target.value)}
                    style={{ width: '100%', boxSizing: 'border-box', padding: '4px 6px', fontSize: 12, borderRadius: 4, border: '1px solid #cbd5e1' }}
                  />
                </div>
                <div>
                  <div style={{ fontSize: 11, color: '#64748b', marginBottom: 2 }}>時期</div>
                  <input
                    type="text"
                    value={s.period}
                    onChange={(e) => updateField(idx, 'period', e.target.value)}
                    placeholder="例: 2026年12月上旬（少額打診）"
                    style={{ width: '100%', boxSizing: 'border-box', padding: '5px 8px', fontSize: 12, borderRadius: 4, border: '1px solid #cbd5e1' }}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <div style={{ fontSize: 11, color: '#64748b', marginBottom: 2 }}>狙い</div>
                  <input
                    type="text"
                    value={s.aim}
                    onChange={(e) => updateField(idx, 'aim', e.target.value)}
                    placeholder="例: お試し買い圏での少額エントリー"
                    style={{ width: '100%', boxSizing: 'border-box', padding: '5px 8px', fontSize: 12, borderRadius: 4, border: '1px solid #cbd5e1' }}
                  />
                </div>
                <div>
                  <div style={{ fontSize: 11, color: '#64748b', marginBottom: 2 }}>条件</div>
                  <input
                    type="text"
                    value={s.condition}
                    onChange={(e) => updateField(idx, 'condition', e.target.value)}
                    placeholder="例: 575〜595円で指値・下げ止まり確認"
                    style={{ width: '100%', boxSizing: 'border-box', padding: '5px 8px', fontSize: 12, borderRadius: 4, border: '1px solid #cbd5e1' }}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* フッターボタン */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: '#f8fafc',
              color: '#475569',
              border: '1px solid #cbd5e1',
              borderRadius: 6,
              padding: '7px 14px',
              fontSize: 13,
              cursor: 'pointer',
            }}
          >
            キャンセル
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={saving}
            style={{
              background: saving ? '#94a3b8' : '#2563eb',
              color: '#fff',
              border: 'none',
              borderRadius: 6,
              padding: '7px 18px',
              fontSize: 13,
              fontWeight: 'bold',
              cursor: saving ? 'not-allowed' : 'pointer',
            }}
          >
            {saving ? '保存中...' : '分割購入を保存'}
          </button>
        </div>
      </div>
    </div>
  );
}
