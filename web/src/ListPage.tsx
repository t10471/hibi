import { useEffect, useMemo, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, onSnapshot, query, updateDoc, where } from 'firebase/firestore';
import { ScoreBreakdownBar } from './components/ScoreBreakdownBar';
import { ScenarioPlanPatch, StepEditorModal } from './components/StepEditorModal';
import { db } from './firebase';
import { useStockScenarios } from './hooks/useStockScenarios';
import { ScenarioStatus, StockScenario } from './types';
import { effectiveStatus, extractCurrentPrice, isBuyOpportunity, isFullBuyOpportunity, statusMeta, verdictBadgeMeta } from './utils/verdictMeta';

interface ListPageProps {
  onOpenGuide?: () => void;
}

export function ListPage({ onOpenGuide }: ListPageProps) {
  const { scenarios, loading } = useStockScenarios();
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'FULL_BUY' | 'BUY_OPPORTUNITY' | ScenarioStatus>('ALL');
  const [marketFilter, setMarketFilter] = useState<'ALL' | 'US' | 'JP'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [qtyDraft, setQtyDraft] = useState('');
  const [avgCostDraft, setAvgCostDraft] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [editingGeminiId, setEditingGeminiId] = useState<string | null>(null);
  const [geminiUrlDraft, setGeminiUrlDraft] = useState('');
  const [geminiUrlError, setGeminiUrlError] = useState<string | null>(null);
  const [editingStepsScenario, setEditingStepsScenario] = useState<StockScenario | null>(null);
  const [activeRequestsBySymbol, setActiveRequestsBySymbol] = useState<Record<string, 'PENDING' | 'RUNNING'>>({});
  const [requestErrorsBySymbol, setRequestErrorsBySymbol] = useState<Record<string, string>>({});
  const [submittingSymbol, setSubmittingSymbol] = useState<string | null>(null);

  useEffect(() => {
    const q = query(
      collection(db, 'stock_analysis_requests'),
      where('status', 'in', ['PENDING', 'RUNNING'])
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const next: Record<string, 'PENDING' | 'RUNNING'> = {};
        snap.docs.forEach((d) => {
          const data = d.data();
          const sym = String(data.symbol || '').trim().toUpperCase();
          const st = String(data.status || '').toUpperCase();
          if (sym && (st === 'PENDING' || st === 'RUNNING')) {
            next[sym] = st;
          }
        });
        setActiveRequestsBySymbol(next);
      },
      (err) => console.warn('Failed to listen stock_analysis_requests:', err)
    );
    return () => unsub();
  }, []);

  const handleRequestRealtimeAnalysis = async (sc: StockScenario) => {
    if (!sc.id || !sc.symbol) return;
    const sym = sc.symbol.trim().toUpperCase();
    if (activeRequestsBySymbol[sym] || submittingSymbol === sym) return;
    setSubmittingSymbol(sym);
    setRequestErrorsBySymbol((prev) => {
      if (!prev[sym]) return prev;
      const next = { ...prev };
      delete next[sym];
      return next;
    });
    try {
      const reqRef = await addDoc(collection(db, 'stock_analysis_requests'), {
        symbol: sym,
        scenarioId: sc.id,
        status: 'PENDING',
        requestedAt: new Date().toISOString(),
        source: 'web',
      });
      const unsubReq = onSnapshot(reqRef, (snap) => {
        const d = snap.data();
        if (!d) return;
        const st = String(d.status || '').toUpperCase();
        if (st === 'ERROR') {
          setRequestErrorsBySymbol((prev) => ({
            ...prev,
            [sym]: String(d.error || '不明なエラーが発生しました'),
          }));
          unsubReq();
        } else if (st === 'DONE') {
          unsubReq();
        }
      });
    } catch (err: any) {
      setRequestErrorsBySymbol((prev) => ({
        ...prev,
        [sym]: String(err?.message || err),
      }));
    } finally {
      setSubmittingSymbol(null);
    }
  };

  const isJpStock = (sc: StockScenario): boolean => {
    const m = (sc.market || '').trim().toUpperCase();
    const s = (sc.symbol || '').trim().toUpperCase();
    return m === 'TYO' || m === 'JP' || /^\d{3,4}[A-Z]?$/.test(s);
  };

  const counts = useMemo(() => {
    const c = { ALL: scenarios.length, FULL_BUY: 0, BUY_OPPORTUNITY: 0, HOLDING: 0, WATCH: 0, ARCHIVED: 0, US: 0, JP: 0 };
    scenarios.forEach((sc) => {
      c[effectiveStatus(sc)]++;
      if (isFullBuyOpportunity(sc)) c.FULL_BUY++;
      if (isBuyOpportunity(sc)) c.BUY_OPPORTUNITY++;
      if (isJpStock(sc)) c.JP++;
      else c.US++;
    });
    return c;
  }, [scenarios]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const base = scenarios.filter((sc) => {
      if (marketFilter === 'JP' && !isJpStock(sc)) return false;
      if (marketFilter === 'US' && isJpStock(sc)) return false;
      if (q) {
        const hay = `${sc.symbol || ''} ${sc.name || ''} ${sc.market || ''} ${sc.summary || ''} ${sc.growthScenario || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    if (statusFilter === 'ALL') {
      // Show HOLDING first, then WATCH, then ARCHIVED
      const order: Record<ScenarioStatus, number> = { HOLDING: 0, WATCH: 1, ARCHIVED: 2 };
      return [...base].sort((a, b) => order[effectiveStatus(a)] - order[effectiveStatus(b)]);
    }
    if (statusFilter === 'FULL_BUY') {
      return base
        .filter((sc) => isFullBuyOpportunity(sc))
        .sort((a, b) => (b.latestScore ?? -1) - (a.latestScore ?? -1));
    }
    if (statusFilter === 'BUY_OPPORTUNITY') {
      return base
        .filter((sc) => isBuyOpportunity(sc))
        .sort((a, b) => (b.latestScore ?? -1) - (a.latestScore ?? -1));
    }
    return base.filter((sc) => effectiveStatus(sc) === statusFilter);
  }, [scenarios, statusFilter, marketFilter, searchQuery]);

  const handleStatusChange = async (sc: StockScenario, nextStatus: ScenarioStatus) => {
    if (!sc.id) return;
    try {
      await updateDoc(doc(db, 'stock_scenarios', sc.id), { status: nextStatus });
    } catch (err: any) {
      alert(`状況切替エラー: ${err?.message || err}`);
    }
  };

  const handleSaveHoldingDetails = async (sc: StockScenario) => {
    if (!sc.id) return;
    const trimmedQty = qtyDraft.trim();
    const trimmedCost = avgCostDraft.trim();
    const trimmedNote = noteDraft.trim();
    const updates: Record<string, any> = {
      holdingQuantity: trimmedQty,
      averageCost: trimmedCost,
      holdingNote: trimmedNote,
    };
    if ((trimmedQty || trimmedCost) && effectiveStatus(sc) === 'WATCH') {
      updates.status = 'HOLDING';
    }
    await updateDoc(doc(db, 'stock_scenarios', sc.id), updates);
    setEditingNoteId(null);
  };

  const handleSaveGeminiUrl = async (sc: StockScenario, clear = false) => {
    if (!sc.id) return;
    const trimmed = clear ? '' : geminiUrlDraft.trim();
    if (trimmed && !/^https:\/\//i.test(trimmed)) {
      setGeminiUrlError('https:// で始まるURLを入力してください');
      return;
    }
    await updateDoc(doc(db, 'stock_scenarios', sc.id), {
      geminiShareUrl: trimmed,
    });
    setGeminiUrlError(null);
    setEditingGeminiId(null);
  };

  const handleToggleStepDone = async (sc: StockScenario, stepNumber: number) => {
    if (!sc.id) return;
    const todayStr = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' });
    const updatedSteps = (sc.steps || []).map((s) => {
      if (s.step !== stepNumber) return s;
      const nextDone = !s.isDone;
      if (nextDone) {
        return { ...s, isDone: true, doneAt: s.doneAt || todayStr };
      }
      const { doneAt: _removed, ...rest } = s;
      return { ...rest, isDone: false };
    });
    const updates: Record<string, any> = { steps: updatedSteps };
    const anyDone = updatedSteps.some((s) => s.isDone);
    const curStatus = effectiveStatus(sc);
    if (anyDone && curStatus === 'WATCH') {
      updates.status = 'HOLDING';
    } else if (
      !anyDone &&
      curStatus === 'HOLDING' &&
      !sc.holdingQuantity?.trim() &&
      !sc.averageCost?.trim()
    ) {
      updates.status = 'WATCH';
    }
    await updateDoc(doc(db, 'stock_scenarios', sc.id), updates);
  };

  const handleSaveSteps = async (sc: StockScenario, patch: ScenarioPlanPatch) => {
    if (!sc.id) return;
    const anyDone = patch.steps.some((s) => s.isDone);
    const curStatus = effectiveStatus(sc);
    const updates: Record<string, any> = {
      targetPrice: patch.targetPrice,
      growthScenario: patch.growthScenario,
      steps: patch.steps,
    };
    if (anyDone && curStatus === 'WATCH') {
      updates.status = 'HOLDING';
    } else if (!anyDone && curStatus === 'HOLDING' && !sc.holdingQuantity?.trim() && !sc.averageCost?.trim()) {
      updates.status = 'WATCH';
    }
    await updateDoc(doc(db, 'stock_scenarios', sc.id), updates);
  };

  const handleDelete = async (id?: string, name?: string, isHolding?: boolean) => {
    if (!id) return;
    const msg = isHolding
      ? `💼 保有中の銘柄「${name || 'この銘柄'}」のシナリオを削除してもよろしいですか？`
      : `「${name || 'この銘柄'}」のWatchシナリオを削除してもよろしいですか？`;
    if (!window.confirm(msg)) return;
    try {
      await deleteDoc(doc(db, 'stock_scenarios', id));
    } catch (err: any) {
      alert(`削除エラー: ${err.message}`);
    }
  };

  if (loading) {
    return <div style={{ textAlign: 'center', padding: 40, color: '#6b7280' }}>読み込み中...</div>;
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <h2 style={{ fontSize: 18, margin: 0 }}>
            📊 監視・保有シナリオ ({filtered.length === scenarios.length ? `${scenarios.length}件` : `${filtered.length} / ${scenarios.length}件`})
          </h2>
          <span style={{ fontSize: 11, color: '#64748b' }}>※ 状況・購入済はAI分析へ即時反映</span>
        </div>

        {/* 検索バー & 米国/日本フィルタ */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="🔍 銘柄名・ティッカー検索..."
              style={{
                padding: '6px 28px 6px 10px',
                borderRadius: 999,
                border: '1px solid #cbd5e1',
                fontSize: 12,
                width: 210,
                background: 'white',
                color: '#0f172a',
              }}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                title="検索をクリア"
                style={{
                  position: 'absolute',
                  right: 6,
                  background: 'none',
                  border: 'none',
                  color: '#64748b',
                  cursor: 'pointer',
                  fontSize: 12,
                  padding: '2px 4px',
                }}
              >
                ✕
              </button>
            )}
          </div>
          <div style={{ display: 'flex', gap: 4 }}>
            {(
              [
                { id: 'ALL', label: '全市場' },
                { id: 'US', label: `🇺🇸 米国 (${counts.US})` },
                { id: 'JP', label: `🇯🇵 日本 (${counts.JP})` },
              ] as const
            ).map((m) => {
              const active = marketFilter === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMarketFilter(active && m.id !== 'ALL' ? 'ALL' : m.id)}
                  style={{
                    background: active ? '#0f172a' : '#f1f5f9',
                    color: active ? 'white' : '#334155',
                    border: '1px solid ' + (active ? '#0f172a' : '#cbd5e1'),
                    borderRadius: 999,
                    padding: '5px 10px',
                    fontSize: 12,
                    fontWeight: active ? 'bold' : 500,
                    cursor: 'pointer',
                  }}
                >
                  {m.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
        {/* ステータスフィルタ */}
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {(
            [
              { id: 'ALL', label: `すべて (${counts.ALL})` },
              { id: 'FULL_BUY', label: `🚀 本買い70+ (${counts.FULL_BUY})` },
              { id: 'BUY_OPPORTUNITY', label: `🌱 購入好機60+ (${counts.BUY_OPPORTUNITY})` },
              { id: 'HOLDING', label: `💼 保有中 (${counts.HOLDING})` },
              { id: 'WATCH', label: `👀 注目・様子見 (${counts.WATCH})` },
              { id: 'ARCHIVED', label: `📦 見送り (${counts.ARCHIVED})` },
            ] as const
          ).map((tab) => {
            const active = statusFilter === tab.id;
            const isFullTab = tab.id === 'FULL_BUY';
            const isBuyTab = tab.id === 'BUY_OPPORTUNITY';
            return (
              <button
                key={tab.id}
                onClick={() => setStatusFilter(active && tab.id !== 'ALL' ? 'ALL' : tab.id)}
                style={{
                  background: active
                    ? isFullTab
                      ? '#15803d'
                      : isBuyTab
                      ? '#0369a1'
                      : '#1e293b'
                    : '#e2e8f0',
                  color: active ? 'white' : '#334155',
                  border: 'none',
                  borderRadius: 999,
                  padding: '5px 12px',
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
      </div>

      {filtered.length === 0 ? (
        <div style={{ padding: 48, textAlign: 'center', background: '#f9fafb', borderRadius: 8, color: '#6b7280', border: '1px dashed #d1d5db' }}>
          <p style={{ margin: '0 0 8px 0', fontSize: 15, fontWeight: 'bold' }}>該当するシナリオはありません</p>
          <p style={{ margin: 0, fontSize: 13 }}>「新規登録」または「AI分析レポート」の候補から追加してください。</p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {filtered.map((sc) => {
            const st = effectiveStatus(sc);
            const stMeta = statusMeta(st);
            const badge = sc.latestVerdict ? verdictBadgeMeta(sc.latestVerdict) : null;
            const isEditingNote = editingNoteId === sc.id;

            return (
              <div
                key={sc.id}
                style={{
                  background: 'white',
                  border:
                    sc.latestVerdict === 'SELL'
                      ? '2px solid #ef4444'
                      : `1px solid ${st === 'HOLDING' ? '#bbf7d0' : '#e5e7eb'}`,
                  borderRadius: 10,
                  padding: 20,
                  boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
                  opacity: st === 'ARCHIVED' ? 0.72 : 1,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10, gap: 12, flexWrap: 'wrap' }}>
                  <div>
                    <h3 style={{ margin: '0 0 6px 0', fontSize: 19, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span>{sc.name}</span>
                      <span style={{ fontSize: 14, color: '#6b7280', fontWeight: 'normal' }}>({sc.symbol}:{sc.market})</span>
                      <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 999, fontWeight: 'bold', background: stMeta.bg, color: stMeta.color }}>
                        {stMeta.label}
                      </span>
                      {badge ? (
                        <span
                          title={sc.latestVerdictReason || ''}
                          style={{
                            fontSize: 11,
                            padding: '2px 8px',
                            borderRadius: 6,
                            fontWeight: 'bold',
                            background: badge.bg,
                            color: badge.color,
                            border: `1px solid ${badge.border}`,
                          }}
                        >
                          {badge.label}
                          {typeof sc.latestScore === 'number' ? ` (${sc.latestScore}点)` : ''}{' '}
                          {sc.latestCheckedAt ? `(${sc.latestCheckedAt})` : ''}
                        </span>
                      ) : st !== 'ARCHIVED' ? (
                        <span
                          style={{
                            fontSize: 11,
                            padding: '2px 8px',
                            borderRadius: 6,
                            fontWeight: 'bold',
                            background: '#f1f5f9',
                            color: '#475569',
                            border: '1px solid #cbd5e1',
                          }}
                        >
                          ⏳ 次回AI分析待ち (08:15日本 / 22:00米国に判定)
                        </span>
                      ) : null}
                    </h3>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 2 }}>
                      <div style={{ fontSize: 13, color: '#1d4ed8', fontWeight: 'bold' }}>{sc.targetHorizon}</div>
                      {sc.targetPrice && (
                        <span
                          style={{
                            fontSize: 12,
                            fontWeight: 'bold',
                            color: '#15803d',
                            background: '#dcfce7',
                            border: '1px solid #86efac',
                            borderRadius: 999,
                            padding: '1px 9px',
                          }}
                        >
                          🎯 目標: {sc.targetPrice}
                        </span>
                      )}
                      {(() => {
                        const curPrice = extractCurrentPrice(sc.latestPrice, sc.latestVerdictReason);
                        if (!curPrice) return null;
                        return (
                          <span
                            style={{
                              fontSize: 12,
                              fontWeight: 'bold',
                              color: '#0369a1',
                              background: '#e0f2fe',
                              border: '1px solid #bae6fd',
                              borderRadius: 999,
                              padding: '1px 9px',
                            }}
                          >
                            💵 現在: {curPrice}
                          </span>
                        );
                      })()}
                    </div>
                    {(sc.latestVerdictReason || sc.latestGates || typeof sc.latestScore === 'number' || sc.latestScoreBreakdown) && (
                      <div
                        style={{
                          fontSize: 12,
                          color: '#0f172a',
                          background: '#f8fafc',
                          border: '1px solid #e2e8f0',
                          borderRadius: 6,
                          padding: '8px 10px',
                          marginTop: 6,
                          fontWeight: 500,
                          display: 'grid',
                          gap: 6,
                        }}
                      >
                        {sc.latestVerdictReason && <div>🤖 AI最新診断: {sc.latestVerdictReason}</div>}
                        <ScoreBreakdownBar
                          score={sc.latestScore}
                          breakdown={sc.latestScoreBreakdown}
                          gates={sc.latestGates}
                          priceZone={sc.latestPriceZone}
                          priceDiffPct={sc.latestPriceDiffPct}
                          targetBuyUpper={sc.latestTargetBuyUpper}
                          technicalSignals={sc.latestTechnicalSignals}
                          actionSuggestion={sc.latestActionSuggestion}
                          scheduleEarly={sc.latestScheduleEarly}
                          nextStepNotifyDate={sc.latestNextStepNotifyDate}
                          recentBuyCooldown={sc.latestRecentBuyCooldown}
                          lastBuyDate={sc.latestLastBuyDate}
                          daysSinceLastBuy={sc.latestDaysSinceLastBuy}
                          verdict={sc.latestVerdict}
                          allStepsDone={(sc.steps?.length ?? 0) > 0 && sc.steps.every((s) => Boolean(s.isDone))}
                          entryTier={sc.latestEntryTier}
                          gateBlocked={sc.latestGateBlocked}
                          gateReasons={sc.latestGateReasons}
                          fearBypass={sc.latestFearBypass}
                          fearBypassReason={sc.latestFearBypassReason}
                          onOpenGuide={onOpenGuide}
                        />
                      </div>
                    )}
                    {sc.realtimeAnalyses && sc.realtimeAnalyses.length > 0 && (
                      <div
                        style={{
                          marginTop: 8,
                          background: '#eff6ff',
                          border: '1px solid #bfdbfe',
                          borderRadius: 6,
                          padding: '8px 10px',
                          display: 'grid',
                          gap: 8,
                        }}
                      >
                        <div style={{ fontSize: 11, fontWeight: 'bold', color: '#1e40af' }}>
                          ⚡ リアルタイム再分析（追記 {sc.realtimeAnalyses.length}件・次回定期実行でクリア）
                        </div>
                        {[...sc.realtimeAnalyses].reverse().map((rt, rIdx) => {
                          const rtBadge = verdictBadgeMeta(rt.verdict);
                          const timeLabel =
                            rt.analyzedAtLabel ||
                            (rt.analyzedAt ? rt.analyzedAt.slice(5, 16).replace('T', ' ') : '');
                          return (
                            <div
                              key={rt.id || `rt_${rIdx}`}
                              style={{
                                background: 'white',
                                border: '1px solid #dbeafe',
                                borderRadius: 6,
                                padding: '8px 10px',
                                display: 'grid',
                                gap: 6,
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 11 }}>
                                <span style={{ fontWeight: 'bold', color: '#1e40af' }}>🕒 {timeLabel}</span>
                                <span
                                  style={{
                                    padding: '1px 7px',
                                    borderRadius: 999,
                                    background: rtBadge.bg,
                                    color: rtBadge.color,
                                    border: `1px solid ${rtBadge.border}`,
                                    fontWeight: 'bold',
                                  }}
                                >
                                  {rtBadge.label}
                                </span>
                                {rt.currentPrice && (
                                  <span style={{ color: '#0f172a', fontWeight: 'bold' }}>
                                    {rt.currentPrice}
                                  </span>
                                )}
                              </div>
                              {rt.oneLiner && (
                                <div style={{ fontSize: 12, color: '#0f172a', fontWeight: 500 }}>
                                  {rt.oneLiner}
                                </div>
                              )}
                              <ScoreBreakdownBar
                                gates={rt.gates}
                                priceZone={rt.priceZone}
                                priceDiffPct={rt.priceDiffPct}
                                targetBuyUpper={rt.targetBuyUpper}
                                technicalSignals={rt.technicalSignals}
                                actionSuggestion={rt.actionSuggestion}
                                scheduleEarly={rt.scheduleEarly}
                                nextStepNotifyDate={rt.nextStepNotifyDate}
                                recentBuyCooldown={rt.recentBuyCooldown}
                                lastBuyDate={rt.lastBuyDate}
                                daysSinceLastBuy={rt.daysSinceLastBuy}
                                verdict={rt.verdict}
                                allStepsDone={(sc.steps?.length ?? 0) > 0 && sc.steps.every((s) => Boolean(s.isDone))}
                                entryTier={rt.entryTier}
                                gateBlocked={rt.gateBlocked}
                                gateReasons={rt.gateReasons}
                                fearBypass={rt.fearBypass}
                                fearBypassReason={rt.fearBypassReason}
                                onOpenGuide={onOpenGuide}
                              />
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    {st !== 'ARCHIVED' && (() => {
                      const symKey = sc.symbol.trim().toUpperCase();
                      const reqStatus = activeRequestsBySymbol[symKey];
                      const busy = Boolean(reqStatus) || submittingSymbol === symKey;
                      const label =
                        reqStatus === 'RUNNING'
                          ? '⚡ 分析中...'
                          : reqStatus === 'PENDING' || submittingSymbol === symKey
                          ? '⏳ 待機中...'
                          : '⚡ 今すぐ再分析';
                      return (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleRequestRealtimeAnalysis(sc)}
                          title="ローカルMacでyfinance+19種テクニカル+Neonによるリアルタイム再分析を実行し追記します"
                          style={{
                            background: busy ? '#dbeafe' : '#0284c7',
                            color: busy ? '#1e40af' : 'white',
                            border: 'none',
                            borderRadius: 4,
                            padding: '5px 12px',
                            fontSize: 12,
                            fontWeight: 'bold',
                            cursor: busy ? 'wait' : 'pointer',
                          }}
                        >
                          {label}
                        </button>
                      );
                    })()}
                    {requestErrorsBySymbol[sc.symbol.trim().toUpperCase()] && (
                      <div
                        style={{
                          width: '100%',
                          fontSize: 11,
                          color: '#991b1b',
                          background: '#fef2f2',
                          border: '1px solid #fecaca',
                          borderRadius: 4,
                          padding: '4px 8px',
                        }}
                      >
                        ⚠️ 再分析エラー: {requestErrorsBySymbol[sc.symbol.trim().toUpperCase()]}
                      </div>
                    )}
                    <a
                      href={`https://www.google.com/finance/quote/${encodeURIComponent(sc.symbol)}:${encodeURIComponent(sc.market)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        background: '#eff6ff',
                        color: '#1d4ed8',
                        border: '1px solid #bfdbfe',
                        borderRadius: 4,
                        padding: '5px 12px',
                        fontSize: 12,
                        textDecoration: 'none',
                        fontWeight: 'bold',
                      }}
                    >
                      📈 Google Finance ↗
                    </a>
                    {sc.geminiShareUrl && /^https:\/\//i.test(sc.geminiShareUrl.trim()) ? (
                      <>
                        <a
                          href={sc.geminiShareUrl.trim()}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{
                            background: '#f5f3ff',
                            color: '#6d28d9',
                            border: '1px solid #ddd6fe',
                            borderRadius: 4,
                            padding: '5px 12px',
                            fontSize: 12,
                            textDecoration: 'none',
                            fontWeight: 'bold',
                          }}
                        >
                          💬 Gemini会話 ↗
                        </a>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingGeminiId(sc.id || null);
                            setGeminiUrlDraft(sc.geminiShareUrl || '');
                            setGeminiUrlError(null);
                          }}
                          title="Gemini共有URLを編集"
                          style={{
                            background: '#fff',
                            color: '#6d28d9',
                            border: '1px solid #ddd6fe',
                            borderRadius: 4,
                            padding: '5px 8px',
                            fontSize: 12,
                            cursor: 'pointer',
                          }}
                        >
                          ✏️
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingGeminiId(sc.id || null);
                          setGeminiUrlDraft(sc.geminiShareUrl || '');
                          setGeminiUrlError(null);
                        }}
                        style={{
                          background: '#f5f3ff',
                          color: '#6d28d9',
                          border: '1px dashed #c4b5fd',
                          borderRadius: 4,
                          padding: '5px 12px',
                          fontSize: 12,
                          fontWeight: 'bold',
                          cursor: 'pointer',
                        }}
                      >
                        💬 Gemini URLを追加
                      </button>
                    )}
                    {editingGeminiId === sc.id && (
                      <div
                        onClick={() => {
                          setEditingGeminiId(null);
                          setGeminiUrlError(null);
                        }}
                        style={{
                          position: 'fixed',
                          inset: 0,
                          background: 'rgba(15, 23, 42, 0.45)',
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
                            borderRadius: 10,
                            padding: 20,
                            width: '100%',
                            maxWidth: 480,
                            boxShadow: '0 20px 40px rgba(0,0,0,0.18)',
                          }}
                        >
                          <div style={{ fontWeight: 'bold', fontSize: 15, marginBottom: 6 }}>
                            💬 Gemini共有URLを設定（{sc.name}）
                          </div>
                          <div style={{ fontSize: 12, color: '#64748b', marginBottom: 10 }}>
                            Geminiの共有リンク（https://〜）を貼り付けてください。空欄にして保存すると削除できます。
                          </div>
                          <input
                            type="url"
                            value={geminiUrlDraft}
                            onChange={(e) => {
                              setGeminiUrlDraft(e.target.value);
                              if (geminiUrlError) setGeminiUrlError(null);
                            }}
                            placeholder="https://gemini.google.com/share/..."
                            autoFocus
                            style={{
                              width: '100%',
                              boxSizing: 'border-box',
                              padding: '8px 10px',
                              fontSize: 13,
                              borderRadius: 6,
                              border: '1px solid #cbd5e1',
                              marginBottom: 8,
                            }}
                          />
                          {geminiUrlError && (
                            <div style={{ color: '#dc2626', fontSize: 12, marginBottom: 8 }}>
                              {geminiUrlError}
                            </div>
                          )}
                          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
                            {sc.geminiShareUrl && (
                              <button
                                type="button"
                                onClick={() => handleSaveGeminiUrl(sc, true)}
                                style={{
                                  marginRight: 'auto',
                                  background: '#fef2f2',
                                  color: '#dc2626',
                                  border: '1px solid #fecaca',
                                  borderRadius: 6,
                                  padding: '6px 12px',
                                  fontSize: 12,
                                  cursor: 'pointer',
                                }}
                              >
                                クリア
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setEditingGeminiId(null);
                                setGeminiUrlError(null);
                              }}
                              style={{
                                background: '#f8fafc',
                                color: '#475569',
                                border: '1px solid #cbd5e1',
                                borderRadius: 6,
                                padding: '6px 12px',
                                fontSize: 12,
                                cursor: 'pointer',
                              }}
                            >
                              キャンセル
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSaveGeminiUrl(sc)}
                              style={{
                                background: '#6d28d9',
                                color: '#fff',
                                border: 'none',
                                borderRadius: 6,
                                padding: '6px 14px',
                                fontSize: 12,
                                fontWeight: 'bold',
                                cursor: 'pointer',
                              }}
                            >
                              保存
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                    <button
                      onClick={() => handleDelete(sc.id, sc.name, st === 'HOLDING')}
                      style={{
                        background: st === 'WATCH' ? '#fef2f2' : 'none',
                        border: '1px solid #fca5a5',
                        color: '#dc2626',
                        borderRadius: 4,
                        padding: '5px 12px',
                        fontSize: 12,
                        fontWeight: st === 'WATCH' ? 'bold' : 'normal',
                        cursor: 'pointer',
                      }}
                    >
                      {st === 'WATCH' ? '🗑️ Watch削除' : '削除'}
                    </button>
                  </div>
                </div>

                {/* ステータス切替 & 保有メモ */}
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12, padding: '8px 10px', background: '#f8fafc', borderRadius: 8, border: '1px solid #e2e8f0' }}>
                  <span style={{ fontSize: 11, color: '#64748b', fontWeight: 600 }}>状況切替:</span>
                  {(
                    [
                      { id: 'WATCH', label: '👀 注目・様子見' },
                      { id: 'HOLDING', label: '💼 保有中' },
                      { id: 'ARCHIVED', label: '📦 見送り' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => void handleStatusChange(sc, opt.id)}
                      style={{
                        background: st === opt.id ? '#1e293b' : 'white',
                        color: st === opt.id ? 'white' : '#475569',
                        border: '1px solid #cbd5e1',
                        borderRadius: 999,
                        padding: '3px 10px',
                        fontSize: 11,
                        fontWeight: st === opt.id ? 'bold' : 'normal',
                        cursor: 'pointer',
                      }}
                    >
                      {opt.label}
                    </button>
                  ))}

                  <span style={{ color: '#cbd5e1' }}>|</span>

                  {isEditingNote ? (
                    <div style={{ display: 'flex', gap: 6, flex: 1, minWidth: 260, flexWrap: 'wrap', alignItems: 'center' }}>
                      <input
                        type="text"
                        value={qtyDraft}
                        onChange={(e) => setQtyDraft(e.target.value)}
                        placeholder="保有数 (例: 10株)"
                        style={{ width: 110, fontSize: 12, padding: '4px 8px', borderRadius: 4, border: '1px solid #94a3b8' }}
                      />
                      <input
                        type="text"
                        value={avgCostDraft}
                        onChange={(e) => setAvgCostDraft(e.target.value)}
                        placeholder="平均取得 (例: $280)"
                        style={{ width: 125, fontSize: 12, padding: '4px 8px', borderRadius: 4, border: '1px solid #94a3b8' }}
                      />
                      <input
                        type="text"
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                        placeholder="買い増し方針・メモ"
                        style={{ flex: '1 1 160px', fontSize: 12, padding: '4px 8px', borderRadius: 4, border: '1px solid #94a3b8' }}
                      />
                      <button
                        onClick={() => handleSaveHoldingDetails(sc)}
                        style={{ background: '#2563eb', color: 'white', border: 'none', borderRadius: 4, padding: '4px 10px', fontSize: 11, fontWeight: 'bold', cursor: 'pointer' }}
                      >
                        保存
                      </button>
                      <button
                        onClick={() => setEditingNoteId(null)}
                        style={{ background: 'white', color: '#475569', border: '1px solid #cbd5e1', borderRadius: 4, padding: '4px 8px', fontSize: 11, cursor: 'pointer' }}
                      >
                        取消
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => {
                        setEditingNoteId(sc.id || null);
                        setQtyDraft(sc.holdingQuantity || '');
                        setAvgCostDraft(sc.averageCost || '');
                        setNoteDraft(sc.holdingNote || '');
                      }}
                      style={{
                        background: 'none',
                        border: 'none',
                        padding: 0,
                        fontSize: 12,
                        color: sc.holdingQuantity || sc.averageCost || sc.holdingNote ? '#0f172a' : '#64748b',
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      💼{' '}
                      {[
                        sc.holdingQuantity ? `保有: ${sc.holdingQuantity}` : '',
                        sc.averageCost ? `取得: ${sc.averageCost}` : '',
                        sc.holdingNote ? sc.holdingNote : '',
                      ]
                        .filter(Boolean)
                        .join(' ／ ') || '保有数・取得単価・メモを設定...'}
                    </button>
                  )}
                </div>

                {sc.growthScenario && (
                  <div
                    style={{
                      background: '#f0fdf4',
                      border: '1px solid #bbf7d0',
                      borderRadius: 8,
                      padding: '8px 12px',
                      margin: '8px 0 6px 0',
                      fontSize: 13,
                      color: '#14532d',
                      lineHeight: 1.5,
                    }}
                  >
                    <strong>📈 成長シナリオ:</strong> {sc.growthScenario}
                  </div>
                )}
                <p style={{ fontSize: 14, color: '#4b5563', margin: '6px 0 10px 0', lineHeight: 1.5 }}>{sc.summary}</p>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 12, fontWeight: 'bold', color: '#334155' }}>
                    📅 分割購入スケジュール ({(sc.steps || []).filter((s) => s.isDone).length}/{(sc.steps || []).length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setEditingStepsScenario(sc)}
                    style={{
                      background: '#f8fafc',
                      color: '#334155',
                      border: '1px solid #cbd5e1',
                      borderRadius: 6,
                      padding: '3px 10px',
                      fontSize: 11,
                      fontWeight: 'bold',
                      cursor: 'pointer',
                    }}
                  >
                    ✏️ 分割購入を編集 / JSON取込
                  </button>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 10 }}>
                  {sc.steps?.map((step) => (
                    <div
                      key={step.step}
                      onClick={() => handleToggleStepDone(sc, step.step)}
                      title="クリックで購入済み / 未購入を切り替え"
                      style={{
                        background: step.isDone ? '#ecfdf5' : '#f8fafc',
                        padding: 12,
                        borderRadius: 6,
                        border: `1px solid ${step.isDone ? '#86efac' : '#e2e8f0'}`,
                        fontSize: 13,
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4, alignItems: 'center' }}>
                        <strong style={{ color: step.isDone ? '#166534' : '#2563eb' }}>
                          {step.isDone ? '✅' : '⬜'} 第{step.step}回 ({step.ratio}) {step.isDone ? '購入済' : ''}
                        </strong>
                        <span style={{ color: '#64748b', fontSize: 12 }}>通知: <b>{step.notifyDate || '-'}</b></span>
                      </div>
                      <div style={{ color: '#475569', fontSize: 12, marginBottom: 4 }}>時期: {step.period}</div>
                      <div style={{ color: '#1e293b' }}><b>狙い:</b> {step.aim}</div>
                      <div style={{ color: '#475569', marginTop: 2 }}><b>条件:</b> {step.condition}</div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {editingStepsScenario && (
        <StepEditorModal
          scenario={editingStepsScenario}
          onSave={(patch) => handleSaveSteps(editingStepsScenario, patch)}
          onClose={() => setEditingStepsScenario(null)}
        />
      )}
    </div>
  );
}
