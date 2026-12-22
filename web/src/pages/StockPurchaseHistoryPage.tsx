import { useEffect, useMemo, useState } from 'react';
import { collection, doc, onSnapshot, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { BuyStep, StockScenario } from '../types';

interface PurchaseRecord {
  key: string;
  scenario: StockScenario;
  step: BuyStep;
  effectiveDate: string;
  isEstimatedDate: boolean;
  marketGroup: 'jp' | 'us';
}

function classifyMarketGroup(symbol: string, market: string): 'jp' | 'us' {
  const m = (market || '').toUpperCase();
  const s = (symbol || '').toUpperCase();
  if (m.includes('TYO') || m.includes('TSE') || m.includes('JP') || m.includes('東証') || s.endsWith('.T')) {
    return 'jp';
  }
  if (/^\d{4}$/.test(s) || /^\d{3}[A-Z]$/.test(s)) {
    return 'jp';
  }
  return 'us';
}

export function StockPurchaseHistoryPage() {
  const [scenarios, setScenarios] = useState<StockScenario[]>([]);
  const [loading, setLoading] = useState(true);
  const [marketFilter, setMarketFilter] = useState<'all' | 'jp' | 'us'>('all');
  const [query, setQuery] = useState('');
  const [savingKey, setSavingKey] = useState<string | null>(null);

  useEffect(() => {
    const unsub = onSnapshot(collection(db, 'stock_scenarios'), (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StockScenario, 'id'>) }));
      setScenarios(list);
      setLoading(false);
    });
    return () => unsub();
  }, []);

  const allRecords = useMemo<PurchaseRecord[]>(() => {
    const rows: PurchaseRecord[] = [];
    for (const sc of scenarios) {
      const group = classifyMarketGroup(sc.symbol, sc.market);
      for (const st of sc.steps || []) {
        if (!st.isDone) continue;
        const doneAt = (st.doneAt || '').trim();
        const notifyDate = (st.notifyDate || '').trim();
        rows.push({
          key: `${sc.id || sc.symbol}_step_${st.step}`,
          scenario: sc,
          step: st,
          effectiveDate: doneAt || notifyDate || '',
          isEstimatedDate: !doneAt,
          marketGroup: group,
        });
      }
    }
    rows.sort((a, b) => {
      const cmp = (b.effectiveDate || '').localeCompare(a.effectiveDate || '');
      if (cmp !== 0) return cmp;
      return b.step.step - a.step.step;
    });
    return rows;
  }, [scenarios]);

  const filteredRecords = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allRecords.filter((r) => {
      if (marketFilter !== 'all' && r.marketGroup !== marketFilter) return false;
      if (!q) return true;
      return (
        r.scenario.symbol.toLowerCase().includes(q) ||
        r.scenario.name.toLowerCase().includes(q) ||
        (r.step.aim || '').toLowerCase().includes(q)
      );
    });
  }, [allRecords, marketFilter, query]);

  const uniqueSymbols = useMemo(
    () => new Set(allRecords.map((r) => r.scenario.symbol)).size,
    [allRecords]
  );

  const latestRecord = allRecords[0];

  const handleUpdateDoneAt = async (rec: PurchaseRecord, newDate: string) => {
    if (!rec.scenario.id) return;
    setSavingKey(rec.key);
    try {
      const updatedSteps = (rec.scenario.steps || []).map((s) =>
        s.step === rec.step.step ? { ...s, doneAt: newDate || undefined } : s
      );
      const cleaned = updatedSteps.map((s) => {
        if (!s.doneAt) {
          const { doneAt: _omit, ...rest } = s;
          return rest;
        }
        return s;
      });
      await updateDoc(doc(db, 'stock_scenarios', rec.scenario.id), { steps: cleaned });
    } finally {
      setSavingKey(null);
    }
  };

  if (loading) {
    return <div style={{ textAlign: 'center', padding: 40, color: '#6b7280' }}>読み込み中...</div>;
  }

  return (
    <div style={{ display: 'grid', gap: 14, maxWidth: 960 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ fontSize: 18, margin: '0 0 2px 0' }}>🧾 購入履歴一覧 ({allRecords.length}件)</h2>
          <div style={{ fontSize: 12, color: '#64748b' }}>
            購入済みチェックが入ったステップを新しい順に表示しています。日付欄から実購入日へ修正できます。
          </div>
        </div>
      </div>

      {/* サマリーカード */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10 }}>
        <div style={{ background: 'white', border: '1px solid #e2e8f0', borderRadius: 10, padding: 12 }}>
          <div style={{ fontSize: 11, color: '#64748b', fontWeight: 600 }}>購入済みステップ総数</div>
          <div style={{ fontSize: 20, fontWeight: 'bold', color: '#0f172a', marginTop: 2 }}>
            {allRecords.length} 回 <span style={{ fontSize: 12, color: '#64748b', fontWeight: 500 }}>（{uniqueSymbols}銘柄）</span>
          </div>
        </div>
        <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 10, padding: 12 }}>
          <div style={{ fontSize: 11, color: '#166534', fontWeight: 600 }}>最後に反映された購入</div>
          {latestRecord ? (
            <div style={{ fontSize: 14, fontWeight: 'bold', color: '#14532d', marginTop: 4 }}>
              {latestRecord.effectiveDate || '日付未設定'} — {latestRecord.scenario.name} ({latestRecord.scenario.symbol}) 第{latestRecord.step.step}回 ({latestRecord.step.ratio})
            </div>
          ) : (
            <div style={{ fontSize: 13, color: '#64748b', marginTop: 4 }}>まだ購入履歴はありません</div>
          )}
        </div>
      </div>

      {/* フィルタ */}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        {(
          [
            { id: 'all', label: `すべて (${allRecords.length})` },
            { id: 'jp', label: `🇯🇵 日本株 (${allRecords.filter((r) => r.marketGroup === 'jp').length})` },
            { id: 'us', label: `🇺🇸 米国株 (${allRecords.filter((r) => r.marketGroup === 'us').length})` },
          ] as const
        ).map((tab) => {
          const active = marketFilter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMarketFilter(tab.id)}
              style={{
                fontSize: 12,
                fontWeight: active ? 'bold' : 500,
                padding: '5px 12px',
                borderRadius: 999,
                border: `1px solid ${active ? '#2563eb' : '#cbd5e1'}`,
                background: active ? '#eff6ff' : 'white',
                color: active ? '#1d4ed8' : '#475569',
                cursor: 'pointer',
              }}
            >
              {tab.label}
            </button>
          );
        })}
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="銘柄・ティッカーで絞り込み..."
          style={{
            marginLeft: 'auto',
            fontSize: 12,
            padding: '5px 10px',
            borderRadius: 8,
            border: '1px solid #cbd5e1',
            minWidth: 180,
          }}
        />
      </div>

      {/* 一覧 */}
      {filteredRecords.length === 0 ? (
        <div
          style={{
            background: 'white',
            border: '1px solid #e2e8f0',
            borderRadius: 10,
            padding: 24,
            textAlign: 'center',
            color: '#64748b',
            fontSize: 13,
          }}
        >
          該当する購入履歴はありません。
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 8 }}>
          {filteredRecords.map((rec) => {
            const sc = rec.scenario;
            const st = rec.step;
            return (
              <div
                key={rec.key}
                style={{
                  background: 'white',
                  border: '1px solid #e2e8f0',
                  borderRadius: 10,
                  padding: '10px 14px',
                  display: 'grid',
                  gap: 6,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 'bold',
                        padding: '2px 8px',
                        borderRadius: 999,
                        background: rec.marketGroup === 'jp' ? '#fef2f2' : '#eff6ff',
                        color: rec.marketGroup === 'jp' ? '#b91c1c' : '#1d4ed8',
                        border: `1px solid ${rec.marketGroup === 'jp' ? '#fecaca' : '#bfdbfe'}`,
                      }}
                    >
                      {rec.marketGroup === 'jp' ? '🇯🇵' : '🇺🇸'} {sc.symbol}:{sc.market}
                    </span>
                    <strong style={{ fontSize: 14, color: '#0f172a' }}>{sc.name}</strong>
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 'bold',
                        padding: '2px 8px',
                        borderRadius: 6,
                        background: '#dcfce7',
                        color: '#166534',
                        border: '1px solid #86efac',
                      }}
                    >
                      ✅ 第{st.step}回 ({st.ratio})
                    </span>
                    {(sc.holdingQuantity || sc.averageCost) && (
                      <span style={{ fontSize: 12, color: '#334155', fontWeight: 600 }}>
                        💼 {sc.holdingQuantity || '-'} / 平均 {sc.averageCost || '-'}
                      </span>
                    )}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 700,
                        padding: '1px 6px',
                        borderRadius: 999,
                        background: rec.isEstimatedDate ? '#fef3c7' : '#dcfce7',
                        color: rec.isEstimatedDate ? '#92400e' : '#166534',
                      }}
                    >
                      {rec.isEstimatedDate ? '予定日' : '購入日'}
                    </span>
                    <input
                      type="date"
                      value={rec.effectiveDate}
                      disabled={savingKey === rec.key}
                      onChange={(e) => handleUpdateDoneAt(rec, e.target.value)}
                      style={{
                        fontSize: 12,
                        padding: '2px 6px',
                        borderRadius: 6,
                        border: '1px solid #cbd5e1',
                        color: '#0f172a',
                      }}
                    />
                  </div>
                </div>

                <div style={{ fontSize: 12, color: '#475569', display: 'grid', gap: 2 }}>
                  {st.aim && <div><strong>狙い:</strong> {st.aim}</div>}
                  {st.condition && <div><strong>条件:</strong> {st.condition}</div>}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
