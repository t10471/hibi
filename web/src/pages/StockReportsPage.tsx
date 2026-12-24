import { useEffect, useMemo, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, getDocs, onSnapshot, query, setDoc, updateDoc, where } from 'firebase/firestore';
import { db } from '../firebase';
import { NewWatchCandidate, StockChannelBrief, StockReport } from '../types';
import { MarkdownView } from '../components/MarkdownView';
import { ScoreBreakdownBar } from '../components/ScoreBreakdownBar';
import { ScoringLogicPanel } from '../components/ScoringLogicPanel';
import { useStockScenarios } from '../hooks/useStockScenarios';
import { buildWatchCandidateGeminiPrompt, GEMINI_WEB_APP_URL } from '../utils/geminiPrompt';
import { parseReportOverview, OverviewSector } from '../utils/reportOverview';
import { effectiveStatus, extractCurrentPrice, verdictBadgeMeta } from '../utils/verdictMeta';
import {
  emptyMonthlyUsage,
  formatCostJpy,
  formatCostUsd,
  GeminiMonthlyUsage,
  subscribeGeminiUsageHistory,
  USD_TO_JPY,
} from '../utils/geminiUsage';

type ReportFilter = 'all' | 'daily_action' | 'weekly_screener' | 'weekly_review' | 'daily_market' | 'daily_gatekeeper';

function verdictStyle(verdict: string): { label: string; bg: string; color: string; border: string } {
  return verdictBadgeMeta(verdict);
}

function sectorBadgeColors(tone: OverviewSector['tone']): { bg: string; color: string; border: string; icon: string } {
  switch (tone) {
    case 'strong':
      return { bg: '#dcfce7', color: '#166534', border: '#86efac', icon: '🟢' };
    case 'positive':
      return { bg: '#dbeafe', color: '#1e40af', border: '#93c5fd', icon: '🔵' };
    case 'caution':
      return { bg: '#fee2e2', color: '#991b1b', border: '#fca5a5', icon: '🔴' };
    default:
      return { bg: '#f1f5f9', color: '#475569', border: '#cbd5e1', icon: '⚪' };
  }
}

interface StockReportsPageProps {
  onOpenScenarioList?: () => void;
  onOpenGuide?: () => void;
}

export function StockReportsPage({ onOpenScenarioList, onOpenGuide }: StockReportsPageProps) {
  const [reports, setReports] = useState<StockReport[]>([]);
  const [channelBriefs, setChannelBriefs] = useState<StockChannelBrief[]>([]);
  const [showChannelBriefs, setShowChannelBriefs] = useState(false);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<ReportFilter>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [copiedPromptKey, setCopiedPromptKey] = useState<string | null>(null);
  const [openPromptKey, setOpenPromptKey] = useState<string | null>(null);
  const [openScoresReportId, setOpenScoresReportId] = useState<string | null>(null);
  const [watchActionBanner, setWatchActionBanner] = useState<{
    reportKey: string;
    symbol: string;
    added: boolean;
  } | null>(null);
  const [automationEnabled, setAutomationEnabled] = useState(true);
  const [monthlyBudgetJpy, setMonthlyBudgetJpy] = useState(1000);
  const [currentUsage, setCurrentUsage] = useState<GeminiMonthlyUsage>(() => emptyMonthlyUsage());
  const { activeSymbols, holdingSymbols, watchSymbols } = useStockScenarios();

  useEffect(() => {
    const unsubUsage = subscribeGeminiUsageHistory((current) => {
      setCurrentUsage(current);
    });
    const unsubSettings = onSnapshot(
      doc(db, 'stock_settings', 'automation'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          setAutomationEnabled(data.enabled !== false);
          setMonthlyBudgetJpy(
            typeof data.monthlyBudgetJpy === 'number' ? data.monthlyBudgetJpy : 1000
          );
        } else {
          setAutomationEnabled(true);
          setMonthlyBudgetJpy(1000);
        }
      },
      (err) => console.warn('Failed to listen stock_settings/automation:', err)
    );
    return () => {
      unsubUsage();
      unsubSettings();
    };
  }, []);

  const defaultNotifyDate = (offsetDays: number): string => {
    const d = new Date(Date.now() + offsetDays * 86400000);
    return d.toISOString().slice(0, 10);
  };

  const handleAddCandidateToWatch = async (cand: NewWatchCandidate) => {
    const sym = cand.symbol.trim().toUpperCase();
    if (!sym) return;
    const steps =
      Array.isArray(cand.steps) && cand.steps.length > 0
        ? cand.steps.map((s, idx) => ({
            step: idx + 1,
            period: s.period || '直近チェック時期未定',
            notifyDate: s.notifyDate && /^\d{4}-\d{2}-\d{2}$/.test(s.notifyDate) ? s.notifyDate : defaultNotifyDate((idx + 1) * 14 - 7),
            ratio: s.ratio || '33%',
            aim: s.aim || cand.reason,
            condition: s.condition || cand.targetHorizon,
            isNotified: false,
            isDone: false,
          }))
        : [
            {
              step: 1,
              period: '1週間後チェック（初回打診）',
              notifyDate: defaultNotifyDate(7),
              ratio: '40%',
              aim: cand.reason,
              condition: cand.targetHorizon || '支持帯での下げ止まり確認',
              isNotified: false,
              isDone: false,
            },
            {
              step: 2,
              period: '1ヶ月後チェック（本玉追加）',
              notifyDate: defaultNotifyDate(30),
              ratio: '60%',
              aim: '業績モメンタム確認後の本玉追加',
              condition: cand.targetHorizon || '25日線回復・トレンド確認',
              isNotified: false,
              isDone: false,
            },
          ];
    await addDoc(collection(db, 'stock_scenarios'), {
      symbol: sym,
      market: cand.market || 'NASDAQ',
      name: cand.name || sym,
      status: 'WATCH',
      holdingNote: '',
      targetHorizon: cand.targetHorizon || '中期監視',
      targetPrice: cand.targetPrice || '',
      growthScenario: cand.growthScenario || '',
      summary: cand.reason,
      steps,
      fullText: [
        '【AI地合い連動提案】',
        cand.reason,
        cand.targetPrice ? `目標株価: ${cand.targetPrice}` : '',
        cand.growthScenario ? `成長シナリオ: ${cand.growthScenario}` : '',
        `目安・想定期間: ${cand.targetHorizon}`,
      ]
        .filter(Boolean)
        .join('\n'),
      createdAt: new Date().toISOString(),
    });
  };

  const handleToggleCandidateWatch = async (
    cand: NewWatchCandidate,
    nextChecked: boolean,
    reportKey: string,
  ) => {
    const sym = cand.symbol.trim().toUpperCase();
    if (!sym) return;
    if (nextChecked) {
      if (!activeSymbols.has(sym)) {
        await handleAddCandidateToWatch(cand);
      }
      setWatchActionBanner({ reportKey, symbol: sym, added: true });
      return;
    }
    if (holdingSymbols.has(sym)) return;
    const snap = await getDocs(
      query(collection(db, 'stock_scenarios'), where('symbol', '==', sym))
    );
    for (const d of snap.docs) {
      const data = d.data();
      if (effectiveStatus({ status: data.status, steps: data.steps }) !== 'HOLDING') {
        await deleteDoc(doc(db, 'stock_scenarios', d.id));
      }
    }
    setWatchActionBanner({ reportKey, symbol: sym, added: false });
  };

  const handleArchiveBySymbol = async (symbol: string) => {
    const snap = await getDocs(
      query(collection(db, 'stock_scenarios'), where('symbol', '==', symbol))
    );
    for (const d of snap.docs) {
      await updateDoc(doc(db, 'stock_scenarios', d.id), { status: 'ARCHIVED' });
    }
  };

  const handleDeleteBySymbol = async (symbol: string) => {
    if (!window.confirm(`「${symbol}」のシナリオを完全に削除しますか？（履歴を残す場合は「見送りにする」を選べます）`)) {
      return;
    }
    const snap = await getDocs(
      query(collection(db, 'stock_scenarios'), where('symbol', '==', symbol.trim().toUpperCase()))
    );
    for (const d of snap.docs) {
      const data = d.data();
      if (effectiveStatus({ status: data.status, steps: data.steps }) !== 'HOLDING') {
        await deleteDoc(doc(db, 'stock_scenarios', d.id));
      }
    }
  };

  const updateAutomationSettings = async (patch: { enabled?: boolean; monthlyBudgetJpy?: number }) => {
    await setDoc(
      doc(db, 'stock_settings', 'automation'),
      { ...patch, updatedAt: new Date().toISOString() },
      { merge: true }
    );
  };

  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, 'stock_reports'),
      (snapshot) => {
        const list: StockReport[] = snapshot.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            type: (data.type as StockReport['type']) || 'daily_market',
            date: String(data.date || ''),
            title: String(data.title || d.id),
            content: String(data.content || ''),
            verdicts: Array.isArray(data.verdicts) ? data.verdicts : [],
            newWatchCandidates: Array.isArray(data.newWatchCandidates) ? data.newWatchCandidates : [],
            goCount: typeof data.goCount === 'number' ? data.goCount : undefined,
            sellCount: typeof data.sellCount === 'number' ? data.sellCount : undefined,
            trimCount: typeof data.trimCount === 'number' ? data.trimCount : undefined,
            scenarioCount: typeof data.scenarioCount === 'number' ? data.scenarioCount : undefined,
            model: data.model ? String(data.model) : undefined,
            createdAt: data.createdAt ? String(data.createdAt) : '',
            updatedAt: data.updatedAt ? String(data.updatedAt) : '',
          };
        });
        list.sort((a, b) => {
          const dateCmp = b.date.localeCompare(a.date);
          if (dateCmp !== 0) return dateCmp;
          return (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || '');
        });
        setReports(list);
        if (list.length > 0 && !expandedId) {
          setExpandedId(list[0].id || null);
        }
        setLoading(false);
      },
      (err) => {
        console.error('Failed to load stock reports:', err);
        setLoading(false);
      }
    );
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const unsubBriefs = onSnapshot(
      collection(db, 'stock_channel_briefs'),
      (snapshot) => {
        const list: StockChannelBrief[] = snapshot.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            videoId: String(data.videoId || d.id),
            channelName: data.channelName ? String(data.channelName) : undefined,
            title: String(data.title || d.id),
            url: data.url ? String(data.url) : undefined,
            published: data.published ? String(data.published) : '',
            updatedAt: data.updatedAt ? String(data.updatedAt) : '',
            sourceKind: data.sourceKind ? String(data.sourceKind) : undefined,
            transcriptChars: typeof data.transcriptChars === 'number' ? data.transcriptChars : 0,
            marketMood: data.marketMood ? String(data.marketMood) : undefined,
            summary: data.summary ? String(data.summary) : '',
            positiveThemesOrStocks: Array.isArray(data.positiveThemesOrStocks)
              ? data.positiveThemesOrStocks.map(String)
              : [],
            cautionOrAvoidStocks: Array.isArray(data.cautionOrAvoidStocks)
              ? data.cautionOrAvoidStocks.map(String)
              : [],
            neutralMentions: Array.isArray(data.neutralMentions)
              ? data.neutralMentions.map(String)
              : [],
            mentionedSymbols: Array.isArray(data.mentionedSymbols)
              ? data.mentionedSymbols.map(String)
              : [],
          };
        });
        list.sort((a, b) =>
          (b.published || b.updatedAt || '').localeCompare(a.published || a.updatedAt || '')
        );
        setChannelBriefs(list.slice(0, 5));
      },
      (err) => {
        console.error('Failed to load stock channel briefs:', err);
      }
    );
    return () => unsubBriefs();
  }, []);

  const filtered = useMemo(() => {
    if (filter === 'all') return reports;
    return reports.filter((r) => r.type === filter);
  }, [reports, filter]);

  const handleDelete = async (report: StockReport) => {
    if (!report.id) return;
    if (!window.confirm(`「${report.title}」を削除しますか？`)) return;
    await deleteDoc(doc(db, 'stock_reports', report.id));
  };

  const copyCandidatePrompt = (key: string, prompt: string) => {
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(prompt);
    }
    setCopiedPromptKey(key);
    setTimeout(() => {
      setCopiedPromptKey((prev) => (prev === key ? null : prev));
    }, 2500);
  };

  return (
    <div>
      <div style={{ marginBottom: 16 }}>
        <h2 style={{ margin: '0 0 4px 0', fontSize: 20, display: 'flex', alignItems: 'center', gap: 8 }}>
          <span>🤖</span> AI 自動定期分析レポート
        </h2>
        <p style={{ margin: 0, fontSize: 13, color: '#64748b' }}>
          ローカル Mac（gemini-4-neon）または Cloud Functions（平日朝 08:17 JST: 保有・Watch判定 / 毎週月曜 08:43 JST: セクター＆新規Watch候補）で自動生成
        </p>
      </div>

      {/* 運用モード（ローカル / Cloud）・月額予算コントロール */}
      {(() => {
        const fxRate = currentUsage.usdToJpyRate || USD_TO_JPY;
        const currentJpy = Math.round(currentUsage.estimatedCostUsd * fxRate);
        const isOverBudget = monthlyBudgetJpy > 0 && currentJpy >= monthlyBudgetJpy;
        const active = automationEnabled && !isOverBudget;
        const isLocalMode = !automationEnabled;
        const pct = monthlyBudgetJpy > 0 ? Math.min(100, (currentJpy / monthlyBudgetJpy) * 100) : 0;

        return (
          <div
            style={{
              background: isLocalMode ? '#eff6ff' : active ? '#f0fdf4' : '#fef2f2',
              border: `1px solid ${isLocalMode ? '#bfdbfe' : active ? '#bbf7d0' : '#fecaca'}`,
              borderRadius: 12,
              padding: '14px 16px',
              marginBottom: 16,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <div>
                <div
                  style={{
                    fontSize: 14,
                    fontWeight: 'bold',
                    color: isLocalMode ? '#1e40af' : active ? '#166534' : '#991b1b',
                  }}
                >
                  {isLocalMode
                    ? '💻 ローカル運用中（Cloud自動分析は停止）'
                    : isOverBudget
                    ? '🛑 Cloud自動分析：月額上限到達のため停止中'
                    : '☁️ Cloud自動分析：稼働中'}
                </div>
                <div style={{ fontSize: 12, color: '#475569', marginTop: 2 }}>
                  今月 ({currentUsage.month}) Cloud API 推計: <strong>{formatCostJpy(currentUsage.estimatedCostUsd, fxRate)}</strong> ({formatCostUsd(currentUsage.estimatedCostUsd)})
                  {monthlyBudgetJpy > 0 ? ` / 上限 ¥${monthlyBudgetJpy.toLocaleString()}` : ' / 上限なし'}
                  {currentUsage.batchRequests ? `（うちバッチ: ${formatCostJpy(currentUsage.batchCostUsd || 0, fxRate)}・${currentUsage.batchRequests}コール）` : ''}
                </div>
              </div>
              <button
                onClick={() => updateAutomationSettings({ enabled: !automationEnabled })}
                style={{
                  background: automationEnabled ? '#dc2626' : '#2563eb',
                  color: 'white',
                  border: 'none',
                  borderRadius: 8,
                  padding: '8px 14px',
                  fontSize: 12,
                  fontWeight: 'bold',
                  cursor: 'pointer',
                }}
              >
                {automationEnabled ? '💻 ローカル運用へ切替（Cloud停止）' : '☁️ Cloud自動分析を再開'}
              </button>
            </div>

            {monthlyBudgetJpy > 0 && (
              <div style={{ background: '#e2e8f0', borderRadius: 999, height: 6, marginTop: 10, overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${pct}%`,
                    height: '100%',
                    background: pct >= 90 ? '#dc2626' : '#2563eb',
                    transition: 'width 0.2s',
                  }}
                />
              </div>
            )}

            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
              <span style={{ fontSize: 11, color: '#64748b' }}>自動停止上限:</span>
              {[
                { value: 500, label: '¥500' },
                { value: 1000, label: '¥1,000' },
                { value: 2000, label: '¥2,000' },
                { value: 0, label: '解除' },
              ].map((opt) => {
                const selected = monthlyBudgetJpy === opt.value;
                return (
                  <button
                    key={opt.value}
                    onClick={() => updateAutomationSettings({ monthlyBudgetJpy: opt.value })}
                    style={{
                      background: selected ? '#1e293b' : 'white',
                      color: selected ? 'white' : '#475569',
                      border: '1px solid #cbd5e1',
                      borderRadius: 999,
                      padding: '3px 10px',
                      fontSize: 11,
                      cursor: 'pointer',
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* フィルタ */}
      <ScoringLogicPanel onOpenGuide={onOpenGuide} />

      {channelBriefs.length > 0 && (
        <div
          style={{
            marginBottom: 14,
            background: 'white',
            border: '1px solid #e2e8f0',
            borderRadius: 10,
            overflow: 'hidden',
          }}
        >
          <button
            type="button"
            onClick={() => setShowChannelBriefs((prev) => !prev)}
            style={{
              width: '100%',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 8,
              padding: '10px 14px',
              background: '#f8fafc',
              border: 'none',
              cursor: 'pointer',
              textAlign: 'left',
              fontSize: 13,
              fontWeight: 'bold',
              color: '#0f172a',
            }}
          >
            <span>
              📺 取り込み済みの後田さん動画要約（最新 {channelBriefs.length} 本）
            </span>
            <span style={{ fontSize: 12, color: '#64748b', fontWeight: 500 }}>
              {showChannelBriefs ? '▲ 閉じる' : '▼ 開く'}
            </span>
          </button>
          {showChannelBriefs && (
            <div style={{ padding: 14, display: 'grid', gap: 14, borderTop: '1px solid #e2e8f0', background: '#f8fafc' }}>
              {channelBriefs.map((b) => {
                const hasTranscript =
                  (b.transcriptChars ?? 0) > 0 || b.sourceKind === 'local_transcript_gemini_cli';
                const pubDate = (b.published || b.updatedAt || '').slice(0, 10);
                const splitItem = (raw: string): { head: string; body: string } => {
                  const cleaned = raw.replace(/^[-・•\s]+/, '').trim();
                  const idx = cleaned.search(/[：:]/);
                  if (idx > 0 && idx < 42) {
                    return {
                      head: cleaned.slice(0, idx).trim(),
                      body: cleaned.slice(idx + 1).trim(),
                    };
                  }
                  return { head: cleaned, body: '' };
                };
                const summaryLines = (b.summary || '')
                  .split('\n')
                  .map((line) => line.trim())
                  .filter(Boolean);
                return (
                  <div
                    key={b.id || b.videoId}
                    style={{
                      padding: 14,
                      borderRadius: 10,
                      border: '1px solid #cbd5e1',
                      background: 'white',
                      display: 'grid',
                      gap: 10,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'flex-start',
                        gap: 8,
                        flexWrap: 'wrap',
                        paddingBottom: 8,
                        borderBottom: '1px solid #e2e8f0',
                      }}
                    >
                      <div style={{ fontSize: 14, fontWeight: 'bold', color: '#0f172a', lineHeight: 1.45, flex: '1 1 320px' }}>
                        {b.url ? (
                          <a
                            href={b.url}
                            target="_blank"
                            rel="noreferrer"
                            style={{ color: '#1d4ed8', textDecoration: 'none' }}
                          >
                            {b.title} ↗
                          </a>
                        ) : (
                          b.title
                        )}
                      </div>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                        {pubDate && (
                          <span style={{ fontSize: 11, color: '#64748b', fontWeight: 500 }}>{pubDate}</span>
                        )}
                        {b.marketMood && (
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 'bold',
                              padding: '2px 8px',
                              borderRadius: 999,
                              background: '#eff6ff',
                              color: '#1e40af',
                            }}
                          >
                            地合い: {b.marketMood}
                          </span>
                        )}
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 'bold',
                            padding: '2px 8px',
                            borderRadius: 999,
                            background: hasTranscript ? '#dcfce7' : '#fef3c7',
                            color: hasTranscript ? '#166534' : '#92400e',
                          }}
                        >
                          {hasTranscript
                            ? `📝 フル字幕 (${(b.transcriptChars ?? 0).toLocaleString()}字)`
                            : '⏳ タイトルのみ（字幕待ち）'}
                        </span>
                      </div>
                    </div>

                    {b.positiveThemesOrStocks && b.positiveThemesOrStocks.length > 0 && (
                      <div
                        style={{
                          background: '#f0fdf4',
                          border: '1px solid #bbf7d0',
                          borderRadius: 8,
                          padding: '10px 12px',
                        }}
                      >
                        <div style={{ fontSize: 12, fontWeight: 'bold', color: '#166534', marginBottom: 6 }}>
                          ✅ 前向き評価・追い風（{b.positiveThemesOrStocks.length}件）
                        </div>
                        <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6 }}>
                          {b.positiveThemesOrStocks.map((item, idx) => {
                            const { head, body } = splitItem(item);
                            return (
                              <li key={idx} style={{ fontSize: 12.5, lineHeight: 1.55, color: '#1e293b' }}>
                                <strong style={{ color: '#14532d' }}>{head}</strong>
                                {body ? <span>：{body}</span> : null}
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    )}

                    {b.cautionOrAvoidStocks && b.cautionOrAvoidStocks.length > 0 && (
                      <div
                        style={{
                          background: '#fef2f2',
                          border: '1px solid #fecaca',
                          borderRadius: 8,
                          padding: '10px 12px',
                        }}
                      >
                        <div style={{ fontSize: 12, fontWeight: 'bold', color: '#991b1b', marginBottom: 6 }}>
                          ⚠️ 非推奨・ボラ大・警戒（{b.cautionOrAvoidStocks.length}件）
                        </div>
                        <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6 }}>
                          {b.cautionOrAvoidStocks.map((item, idx) => {
                            const { head, body } = splitItem(item);
                            return (
                              <li key={idx} style={{ fontSize: 12.5, lineHeight: 1.55, color: '#1e293b' }}>
                                <strong style={{ color: '#991b1b' }}>{head}</strong>
                                {body ? <span>：{body}</span> : null}
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    )}

                    {summaryLines.length > 0 && (
                      <div
                        style={{
                          background: '#f8fafc',
                          border: '1px solid #e2e8f0',
                          borderRadius: 8,
                          padding: '10px 12px',
                        }}
                      >
                        <div style={{ fontSize: 12, fontWeight: 'bold', color: '#334155', marginBottom: 6 }}>
                          📝 要点サマリー
                        </div>
                        <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6 }}>
                          {summaryLines.map((line, idx) => {
                            const { head, body } = splitItem(line);
                            return (
                              <li key={idx} style={{ fontSize: 12.5, lineHeight: 1.55, color: '#334155' }}>
                                {body ? (
                                  <>
                                    <strong style={{ color: '#0f172a' }}>{head}</strong>：{body}
                                  </>
                                ) : (
                                  head
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 18 }}>
        {[
          { id: 'all', label: 'すべて' },
          { id: 'daily_action', label: '🎯 毎朝 売買・Watch判断' },
          { id: 'weekly_screener', label: '🔭 月曜 週次セクター＆候補' },
          { id: 'weekly_review', label: '🔄 金曜 シナリオ見直し' },
          { id: 'daily_market', label: '🌍 過去 地合い' },
          { id: 'daily_gatekeeper', label: '🛡️ 旧門番' },
        ].map((tab) => {
          const active = filter === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setFilter(tab.id as ReportFilter)}
              style={{
                background: active ? '#2563eb' : '#f1f5f9',
                color: active ? 'white' : '#334155',
                border: 'none',
                borderRadius: 999,
                padding: '6px 14px',
                fontSize: 12,
                fontWeight: active ? 'bold' : 500,
                cursor: 'pointer',
              }}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div style={{ textAlign: 'center', padding: 40, color: '#64748b' }}>読み込み中...</div>
      ) : filtered.length === 0 ? (
        <div
          style={{
            textAlign: 'center',
            padding: '48px 20px',
            background: 'white',
            borderRadius: 12,
            border: '1px dashed #cbd5e1',
            color: '#64748b',
          }}
        >
          <div style={{ fontSize: 36, marginBottom: 10 }}>🤖</div>
          <div style={{ fontWeight: 'bold', fontSize: 15, color: '#334155', marginBottom: 6 }}>
            まだ AI 分析レポートがありません
          </div>
          <p style={{ margin: 0, fontSize: 13 }}>
            GitHub Actions の `Stock Analysis Pipeline` を手動実行するか、次回の定期実行後にここにレポートが自動表示されます。
          </p>
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 14 }}>
          {filtered.map((report) => {
            const isExpanded = expandedId === report.id;
            return (
              <div
                key={report.id}
                style={{
                  background: 'white',
                  borderRadius: 10,
                  border: '1px solid #e2e8f0',
                  padding: 18,
                  boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 12,
                    cursor: 'pointer',
                  }}
                  onClick={() => setExpandedId(isExpanded ? null : report.id || null)}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
                      <span
                        style={{
                          fontSize: 11,
                          background: '#eff6ff',
                          color: '#1d4ed8',
                          padding: '2px 8px',
                          borderRadius: 4,
                          fontWeight: 'bold',
                        }}
                      >
                        {report.date}
                      </span>
                      {report.model && (
                        <span
                          style={{
                            fontSize: 11,
                            background: '#f5f3ff',
                            color: '#6d28d9',
                            padding: '2px 8px',
                            borderRadius: 4,
                          }}
                        >
                          {report.model}
                        </span>
                      )}
                      {typeof report.goCount === 'number' && report.goCount > 0 && (
                        <span
                          style={{
                            fontSize: 11,
                            background: '#dcfce7',
                            color: '#166534',
                            padding: '2px 8px',
                            borderRadius: 4,
                            fontWeight: 'bold',
                          }}
                        >
                          GO {report.goCount}件
                        </span>
                      )}
                    </div>
                    <h3 style={{ margin: 0, fontSize: 17, color: '#0f172a' }}>{report.title}</h3>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDelete(report);
                      }}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: '#94a3b8',
                        cursor: 'pointer',
                        fontSize: 14,
                      }}
                      title="レポートを削除"
                    >
                      🗑️
                    </button>
                    <span style={{ fontSize: 13, color: '#2563eb', fontWeight: 600 }}>
                      {isExpanded ? '▲ 閉じる' : '▼ 開く'}
                    </span>
                  </div>
                </div>

                {/* Overall market / macro / sector status summary (visible even when collapsed) */}
                {(() => {
                  const overview = parseReportOverview(report.content);
                  const hasOverview =
                    Boolean(overview.stance) ||
                    overview.metrics.length > 0 ||
                    overview.sectors.length > 0 ||
                    overview.highlights.length > 0 ||
                    overview.reviews.length > 0;
                  if (!hasOverview) return null;
                  return (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      style={{
                        marginTop: 12,
                        padding: 12,
                        background: '#f8fafc',
                        border: '1px solid #cbd5e1',
                        borderRadius: 8,
                        display: 'grid',
                        gap: 8,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 12, fontWeight: 'bold', color: '#0f172a' }}>
                          🌐 全体状況サマリー
                        </span>
                        {overview.stance && (
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 'bold',
                              background: '#e0f2fe',
                              color: '#0369a1',
                              border: '1px solid #bae6fd',
                              padding: '2px 9px',
                              borderRadius: 999,
                            }}
                          >
                            {overview.stance}
                          </span>
                        )}
                      </div>

                      {overview.metrics.length > 0 && (
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {overview.metrics.map((m, idx) => (
                            <span
                              key={`${m.label}_${idx}`}
                              title={m.trend}
                              style={{
                                fontSize: 11,
                                background: 'white',
                                border: '1px solid #e2e8f0',
                                borderRadius: 6,
                                padding: '3px 8px',
                                color: '#1e293b',
                              }}
                            >
                              <strong style={{ color: '#475569' }}>{m.label}:</strong> {m.value}
                              {m.trend ? (
                                <span style={{ color: '#64748b', marginLeft: 4 }}>({m.trend})</span>
                              ) : null}
                            </span>
                          ))}
                        </div>
                      )}

                      {overview.sectors.length > 0 && (
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                          <span style={{ fontSize: 11, fontWeight: 'bold', color: '#475569' }}>セクター評価:</span>
                          {overview.sectors.map((s, idx) => {
                            const c = sectorBadgeColors(s.tone);
                            return (
                              <span
                                key={`${s.sector}_${idx}`}
                                style={{
                                  fontSize: 11,
                                  fontWeight: 'bold',
                                  background: c.bg,
                                  color: c.color,
                                  border: `1px solid ${c.border}`,
                                  borderRadius: 999,
                                  padding: '2px 8px',
                                }}
                              >
                                {c.icon} {s.sector}: {s.rating}
                              </span>
                            );
                          })}
                        </div>
                      )}

                      {overview.highlights.length > 0 && (
                        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: '#334155', lineHeight: 1.5 }}>
                          {overview.highlights.map((h, idx) => (
                            <li key={idx}>{h}</li>
                          ))}
                        </ul>
                      )}

                      {overview.reviews.length > 0 && (
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                          <span style={{ fontSize: 11, fontWeight: 'bold', color: '#475569' }}>過去提案の検証:</span>
                          {overview.reviews.map((rv, idx) => (
                            <span
                              key={`${rv.symbol}_${idx}`}
                              style={{
                                fontSize: 11,
                                background: 'white',
                                border: '1px solid #cbd5e1',
                                borderRadius: 6,
                                padding: '2px 7px',
                                color: '#334155',
                              }}
                            >
                              <strong>{rv.symbol}</strong> {rv.outcome}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Action / verdict chips */}
                {report.verdicts && report.verdicts.length > 0 && (
                  <div style={{ marginTop: 10 }}>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                      {report.verdicts.map((v, i) => {
                        const st = verdictStyle(v.verdict);
                        const symUpper = v.symbol.trim().toUpperCase();
                        const isUnownedWatch = watchSymbols.has(symUpper) && !holdingSymbols.has(symUpper);
                        const curPrice = extractCurrentPrice(v.currentPrice, v.oneLiner);
                        return (
                          <span
                            key={`${v.symbol}_${i}`}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              fontSize: 11,
                              background: st.bg,
                              color: st.color,
                              border: `1px solid ${st.border}`,
                              padding: '3px 8px',
                              borderRadius: 6,
                              fontWeight: 'bold',
                            }}
                            title={v.oneLiner}
                          >
                            <span>
                              {v.symbol}
                              {curPrice ? ` ${curPrice}` : ''}: {st.label}
                              {typeof v.score === 'number' ? ` (${v.score}点)` : ''}
                            </span>
                            {isUnownedWatch && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleDeleteBySymbol(v.symbol);
                                }}
                                title="保有していないWatch銘柄を削除"
                                style={{
                                  background: 'rgba(255,255,255,0.75)',
                                  border: `1px solid ${st.border}`,
                                  color: '#dc2626',
                                  borderRadius: 4,
                                  padding: '0 4px',
                                  fontSize: 10,
                                  lineHeight: '14px',
                                  cursor: 'pointer',
                                }}
                              >
                                🗑️
                              </button>
                            )}
                          </span>
                        );
                      })}
                      {report.verdicts.some((v) => Boolean(v.gates) || typeof v.score === 'number' || Boolean(v.scoreBreakdown)) && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const key = report.id || report.date;
                            setOpenScoresReportId(openScoresReportId === key ? null : key);
                          }}
                          style={{
                            fontSize: 11,
                            fontWeight: 'bold',
                            background: '#eef2ff',
                            color: '#4338ca',
                            border: '1px solid #c7d2fe',
                            borderRadius: 6,
                            padding: '3px 9px',
                            cursor: 'pointer',
                          }}
                        >
                          {openScoresReportId === (report.id || report.date)
                            ? '▲ 判定内訳を閉じる'
                            : '📊 判定内訳を見る'}
                        </button>
                      )}
                    </div>

                    {openScoresReportId === (report.id || report.date) && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        style={{
                          marginTop: 8,
                          padding: 10,
                          background: '#f8fafc',
                          border: '1px solid #cbd5e1',
                          borderRadius: 8,
                          display: 'grid',
                          gap: 8,
                        }}
                      >
                        {report.verdicts.map((v, idx) => {
                          const curPrice = extractCurrentPrice(v.currentPrice, v.oneLiner);
                          return (
                            <div
                              key={`score_${v.symbol}_${idx}`}
                              style={{
                                background: 'white',
                                border: '1px solid #e2e8f0',
                                borderRadius: 6,
                                padding: '8px 10px',
                                display: 'grid',
                                gap: 5,
                              }}
                            >
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                  <strong style={{ fontSize: 12, color: '#0f172a' }}>{v.symbol}</strong>
                                  {curPrice && (
                                    <span
                                      style={{
                                        fontSize: 11,
                                        fontWeight: 'bold',
                                        color: '#0369a1',
                                        background: '#e0f2fe',
                                        border: '1px solid #bae6fd',
                                        borderRadius: 999,
                                        padding: '1px 7px',
                                      }}
                                    >
                                      💵 {curPrice}
                                    </span>
                                  )}
                                </div>
                                <span style={{ fontSize: 11, color: '#475569' }}>{v.oneLiner}</span>
                              </div>
                              <ScoreBreakdownBar
                                score={v.score}
                                breakdown={v.scoreBreakdown}
                                gates={v.gates}
                                priceZone={v.priceZone}
                                priceDiffPct={v.priceDiffPct}
                                targetBuyUpper={v.targetBuyUpper}
                                technicalSignals={v.technicalSignals}
                                actionSuggestion={v.actionSuggestion}
                                scheduleEarly={v.scheduleEarly}
                                nextStepNotifyDate={v.nextStepNotifyDate}
                                recentBuyCooldown={v.recentBuyCooldown}
                                lastBuyDate={v.lastBuyDate}
                                daysSinceLastBuy={v.daysSinceLastBuy}
                                verdict={v.verdict}
                                entryTier={v.entryTier}
                                gateBlocked={v.gateBlocked}
                                gateReasons={v.gateReasons}
                                fearBypass={v.fearBypass}
                                fearBypassReason={v.fearBypassReason}
                                onOpenGuide={onOpenGuide}
                              />
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* AI Holding SELL alerts (scenario broken / exit recommended) */}
                {(() => {
                  const sellAlerts = (report.verdicts || []).filter((v) => v.verdict === 'SELL');
                  if (sellAlerts.length === 0) return null;
                  return (
                    <div
                      style={{
                        marginTop: 12,
                        padding: 12,
                        background: '#fef2f2',
                        border: '2px solid #ef4444',
                        borderRadius: 8,
                      }}
                    >
                      <div style={{ fontSize: 13, fontWeight: 'bold', color: '#991b1b', marginBottom: 8 }}>
                        🚨 撤退売り推奨（SELL）— シナリオ想定外・前提崩壊アラート
                      </div>
                      <div style={{ display: 'grid', gap: 8 }}>
                        {sellAlerts.map((s, idx) => (
                          <div
                            key={`${s.symbol}_sell_${idx}`}
                            style={{
                              background: 'white',
                              padding: '8px 10px',
                              borderRadius: 6,
                              border: '1px solid #fca5a5',
                            }}
                          >
                            <div style={{ fontSize: 13, fontWeight: 'bold', color: '#991b1b' }}>
                              {s.symbol}
                              {s.currentPrice ? ` (${s.currentPrice})` : ''}
                            </div>
                            <div style={{ fontSize: 12, color: '#334155', marginTop: 2 }}>{s.oneLiner}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                {/* AI Watch deletion proposals (human decides) */}
                {(() => {
                  const dropProposals = (report.verdicts || []).filter(
                    (v) =>
                      v.verdict === 'DROP' &&
                      activeSymbols.has(v.symbol.toUpperCase()) &&
                      !holdingSymbols.has(v.symbol.toUpperCase())
                  );
                  if (dropProposals.length === 0) return null;
                  return (
                    <div
                      style={{
                        marginTop: 12,
                        padding: 12,
                        background: '#fef2f2',
                        border: '1px solid #fecaca',
                        borderRadius: 8,
                      }}
                    >
                      <div style={{ fontSize: 12, fontWeight: 'bold', color: '#991b1b', marginBottom: 8 }}>
                        📦 AI からの Watch 除外提案（前提崩壊・セクター逆風 / 最終判断は人間が行います）
                      </div>
                      <div style={{ display: 'grid', gap: 8 }}>
                        {dropProposals.map((p, idx) => (
                          <div
                            key={`${p.symbol}_${idx}`}
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              gap: 10,
                              background: 'white',
                              padding: '8px 10px',
                              borderRadius: 6,
                              border: '1px solid #fca5a5',
                              flexWrap: 'wrap',
                            }}
                          >
                            <div style={{ flex: '1 1 220px' }}>
                              <div style={{ fontSize: 13, fontWeight: 'bold', color: '#991b1b' }}>{p.symbol}</div>
                              <div style={{ fontSize: 12, color: '#475569', marginTop: 2 }}>{p.oneLiner}</div>
                            </div>
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              <button
                                type="button"
                                onClick={() => void handleArchiveBySymbol(p.symbol)}
                                style={{
                                  background: '#f1f5f9',
                                  color: '#334155',
                                  border: '1px solid #cbd5e1',
                                  borderRadius: 6,
                                  padding: '5px 10px',
                                  fontSize: 11,
                                  fontWeight: 'bold',
                                  cursor: 'pointer',
                                }}
                              >
                                📦 見送りにする
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteBySymbol(p.symbol)}
                                style={{
                                  background: '#dc2626',
                                  color: 'white',
                                  border: 'none',
                                  borderRadius: 6,
                                  padding: '5px 10px',
                                  fontSize: 11,
                                  fontWeight: 'bold',
                                  cursor: 'pointer',
                                }}
                              >
                                🗑️ 削除する
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                {/* New Watch candidates proposed from daily market */}
                {report.newWatchCandidates && report.newWatchCandidates.length > 0 && (
                  <div
                    style={{
                      marginTop: 12,
                      padding: 12,
                      background: '#f8fafc',
                      border: '1px solid #cbd5e1',
                      borderRadius: 8,
                    }}
                  >
                    <div style={{ fontSize: 12, fontWeight: 'bold', color: '#1e3a8a', marginBottom: 4 }}>
                      🔭 地合い＆セクター動向からの次期 Watch 候補（チェックで Watch 登録／解除）
                    </div>
                    <div style={{ fontSize: 11, color: '#475569', marginBottom: 8, lineHeight: 1.5 }}>
                      チェックを入れると分割購入計画・通知日付きで <strong>登録シナリオ一覧（👀 Watch中）</strong> に自動追加され、毎朝 08:17 JST の AI 売買診断と 08:30 JST リマインド通知の対象になります（外すと Watch 削除）。
                    </div>
                    {watchActionBanner && watchActionBanner.reportKey === (report.id || report.date) && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 8,
                          flexWrap: 'wrap',
                          background: watchActionBanner.added ? '#dcfce7' : '#f1f5f9',
                          border: `1px solid ${watchActionBanner.added ? '#86efac' : '#cbd5e1'}`,
                          color: watchActionBanner.added ? '#166534' : '#334155',
                          borderRadius: 6,
                          padding: '7px 10px',
                          fontSize: 12,
                          marginBottom: 8,
                        }}
                      >
                        <span>
                          {watchActionBanner.added
                            ? `✅ ${watchActionBanner.symbol} を Watch 登録しました（分割購入ステップ自動設定・毎朝 AI 診断対象）`
                            : `🗑️ ${watchActionBanner.symbol} の Watch 登録を解除しました`}
                        </span>
                        {watchActionBanner.added && onOpenScenarioList && (
                          <button
                            type="button"
                            onClick={onOpenScenarioList}
                            style={{
                              background: '#166534',
                              color: 'white',
                              border: 'none',
                              borderRadius: 6,
                              padding: '4px 10px',
                              fontSize: 11,
                              fontWeight: 'bold',
                              cursor: 'pointer',
                            }}
                          >
                            📋 登録シナリオ一覧を開く →
                          </button>
                        )}
                      </div>
                    )}
                    <div style={{ display: 'grid', gap: 8 }}>
                      {report.newWatchCandidates.map((cand, idx) => {
                        const symUpper = cand.symbol.trim().toUpperCase();
                        const isHolding = holdingSymbols.has(symUpper);
                        const isActive = activeSymbols.has(symUpper);
                        const candKey = `${report.id || report.date}_${cand.symbol}_${idx}`;
                        const geminiPrompt = buildWatchCandidateGeminiPrompt(cand, report.date);
                        const isCopied = copiedPromptKey === candKey;
                        const isPromptOpen = openPromptKey === candKey;
                        return (
                          <div
                            key={candKey}
                            onClick={(e) => e.stopPropagation()}
                            style={{
                              display: 'flex',
                              alignItems: 'flex-start',
                              gap: 10,
                              background: isActive ? '#eff6ff' : 'white',
                              padding: '10px 12px',
                              borderRadius: 8,
                              border: `1px solid ${isActive ? '#93c5fd' : '#e2e8f0'}`,
                            }}
                          >
                            <input
                              id={`watch_cand_${candKey}`}
                              type="checkbox"
                              checked={isActive}
                              disabled={isHolding}
                              onChange={(e) =>
                                void handleToggleCandidateWatch(
                                  cand,
                                  e.target.checked,
                                  report.id || report.date,
                                )
                              }
                              style={{
                                width: 18,
                                height: 18,
                                marginTop: 2,
                                accentColor: '#2563eb',
                                cursor: isHolding ? 'not-allowed' : 'pointer',
                                flexShrink: 0,
                              }}
                            />
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <label
                                htmlFor={`watch_cand_${candKey}`}
                                style={{
                                  display: 'block',
                                  cursor: isHolding ? 'default' : 'pointer',
                                }}
                              >
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                  <div style={{ fontSize: 13, fontWeight: 'bold', color: '#0f172a' }}>
                                    {cand.name} ({cand.symbol}:{cand.market})
                                    {cand.targetHorizon ? (
                                      <span style={{ fontSize: 11, color: '#2563eb', marginLeft: 6 }}>
                                        {cand.targetHorizon}
                                      </span>
                                    ) : null}
                                    {cand.targetPrice ? (
                                      <span
                                        style={{
                                          fontSize: 11,
                                          color: '#15803d',
                                          background: '#dcfce7',
                                          border: '1px solid #86efac',
                                          borderRadius: 999,
                                          padding: '1px 7px',
                                          marginLeft: 6,
                                        }}
                                      >
                                        🎯 {cand.targetPrice}
                                      </span>
                                    ) : null}
                                  </div>
                                  <span
                                    style={{
                                      fontSize: 11,
                                      fontWeight: 'bold',
                                      padding: '2px 8px',
                                      borderRadius: 999,
                                      background: isHolding ? '#dcfce7' : isActive ? '#dbeafe' : '#f1f5f9',
                                      color: isHolding ? '#166534' : isActive ? '#1d4ed8' : '#64748b',
                                    }}
                                  >
                                    {isHolding ? '💼 保有中' : isActive ? '👀 Watch中' : '未登録'}
                                  </span>
                                </div>
                                {cand.growthScenario && (
                                  <div style={{ fontSize: 12, color: '#166534', background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 6, padding: '4px 8px', marginTop: 4 }}>
                                    <strong>📈 成長シナリオ:</strong> {cand.growthScenario}
                                  </div>
                                )}
                                <div style={{ fontSize: 12, color: '#475569', marginTop: 3 }}>{cand.reason}</div>
                              </label>

                              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                                <a
                                  href={GEMINI_WEB_APP_URL}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={() => copyCandidatePrompt(candKey, geminiPrompt)}
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 4,
                                    fontSize: 11,
                                    fontWeight: 'bold',
                                    color: '#4f46e5',
                                    background: '#eef2ff',
                                    border: '1px solid #c7d2fe',
                                    borderRadius: 6,
                                    padding: '4px 10px',
                                    textDecoration: 'none',
                                  }}
                                >
                                  ✨ 質問をコピーして Gemini を開く ↗
                                </a>
                                <button
                                  type="button"
                                  onClick={() => copyCandidatePrompt(candKey, geminiPrompt)}
                                  style={{
                                    fontSize: 11,
                                    fontWeight: 600,
                                    color: isCopied ? '#15803d' : '#334155',
                                    background: isCopied ? '#dcfce7' : '#f8fafc',
                                    border: `1px solid ${isCopied ? '#86efac' : '#cbd5e1'}`,
                                    borderRadius: 6,
                                    padding: '4px 9px',
                                    cursor: 'pointer',
                                  }}
                                >
                                  {isCopied ? '✅ コピーしました' : '📋 質問内容をコピー'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setOpenPromptKey(isPromptOpen ? null : candKey)}
                                  style={{
                                    fontSize: 11,
                                    color: '#475569',
                                    background: 'white',
                                    border: '1px solid #e2e8f0',
                                    borderRadius: 6,
                                    padding: '4px 9px',
                                    cursor: 'pointer',
                                  }}
                                >
                                  {isPromptOpen ? '▲ 質問内容を閉じる' : '📝 質問内容を見る'}
                                </button>
                              </div>

                              {isPromptOpen && (
                                <pre
                                  style={{
                                    marginTop: 8,
                                    marginBottom: 0,
                                    padding: '10px 12px',
                                    background: '#f8fafc',
                                    border: '1px solid #e2e8f0',
                                    borderRadius: 6,
                                    fontSize: 11,
                                    lineHeight: 1.55,
                                    color: '#1e293b',
                                    whiteSpace: 'pre-wrap',
                                    fontFamily: 'inherit',
                                    userSelect: 'all',
                                  }}
                                >
                                  {geminiPrompt}
                                </pre>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {isExpanded && (
                  <div
                    style={{
                      marginTop: 14,
                      paddingTop: 14,
                      borderTop: '1px solid #e2e8f0',
                    }}
                  >
                    <MarkdownView content={report.content} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
