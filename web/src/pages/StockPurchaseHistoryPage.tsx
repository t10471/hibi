import { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { StockScenario, StockTrade } from '../types';
import { effectiveStatus } from '../utils/verdictMeta';

function classifyMarketGroup(symbol: string, market?: string, currency?: string): 'jp' | 'us' {
  if ((currency || '').toUpperCase() === 'JPY') return 'jp';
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

function formatMoney(amount: number, currency: 'USD' | 'JPY'): string {
  if (currency === 'JPY') {
    return `${Math.round(amount).toLocaleString('ja-JP')}円`;
  }
  return `$${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatUnitPrice(price: number, currency: 'USD' | 'JPY'): string {
  if (currency === 'JPY') {
    const hasDecimal = Math.abs(price - Math.round(price)) > 0.001;
    return `${price.toLocaleString('ja-JP', {
      minimumFractionDigits: hasDecimal ? 1 : 0,
      maximumFractionDigits: hasDecimal ? 2 : 0,
    })}円`;
  }
  return `$${price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
}

export function StockPurchaseHistoryPage() {
  const [trades, setTrades] = useState<StockTrade[]>([]);
  const [scenarios, setScenarios] = useState<StockScenario[]>([]);
  const [loading, setLoading] = useState(true);
  const [marketFilter, setMarketFilter] = useState<'all' | 'jp' | 'us'>('all');
  const [query, setQuery] = useState('');

  useEffect(() => {
    let tradesLoaded = false;
    let scenariosLoaded = false;
    const doneCheck = () => {
      if (tradesLoaded && scenariosLoaded) setLoading(false);
    };

    const unsubTrades = onSnapshot(collection(db, 'stock_trades'), (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StockTrade, 'id'>) }));
      setTrades(list);
      tradesLoaded = true;
      doneCheck();
    });

    const unsubScenarios = onSnapshot(collection(db, 'stock_scenarios'), (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StockScenario, 'id'>) }));
      setScenarios(list);
      scenariosLoaded = true;
      doneCheck();
    });

    return () => {
      unsubTrades();
      unsubScenarios();
    };
  }, []);

  const scenarioBySymbol = useMemo(() => {
    const map = new Map<string, StockScenario>();
    for (const sc of scenarios) {
      map.set(sc.symbol.toUpperCase(), sc);
    }
    return map;
  }, [scenarios]);

  const sortedTrades = useMemo(() => {
    return [...trades].sort((a, b) => {
      const cmp = (b.tradeDate || '').localeCompare(a.tradeDate || '');
      if (cmp !== 0) return cmp;
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    });
  }, [trades]);

  const filteredTrades = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sortedTrades.filter((t) => {
      const grp = classifyMarketGroup(t.symbol, t.market, t.currency);
      if (marketFilter !== 'all' && grp !== marketFilter) return false;
      if (!q) return true;
      const sc = scenarioBySymbol.get(t.symbol.toUpperCase());
      const name = (t.name || sc?.name || '').toLowerCase();
      return (
        t.symbol.toLowerCase().includes(q) ||
        name.includes(q) ||
        (t.broker || '').toLowerCase().includes(q) ||
        (t.note || '').toLowerCase().includes(q)
      );
    });
  }, [sortedTrades, marketFilter, query, scenarioBySymbol]);

  const latestTrade = sortedTrades[0];
  const uniqueSymbols = useMemo(
    () => new Set(sortedTrades.map((t) => t.symbol.toUpperCase())).size,
    [sortedTrades]
  );

  // Holdings that have summary qty/cost on stock_scenarios but no trade entries yet
  const holdingsWithoutTrades = useMemo(() => {
    const tradedSet = new Set(sortedTrades.map((t) => t.symbol.toUpperCase()));
    return scenarios
      .filter((sc) => effectiveStatus(sc) === 'HOLDING' && !tradedSet.has(sc.symbol.toUpperCase()))
      .sort((a, b) => a.symbol.localeCompare(b.symbol));
  }, [scenarios, sortedTrades]);

  if (loading) {
    return <div style={{ textAlign: 'center', padding: 40, color: '#6b7280' }}>読み込み中...</div>;
  }

  return (
    <div style={{ display: 'grid', gap: 14, maxWidth: 980 }}>
      <div>
        <h2 style={{ fontSize: 18, margin: '0 0 2px 0' }}>🧾 約定・購入履歴 ({sortedTrades.length}件)</h2>
        <div style={{ fontSize: 12, color: '#64748b' }}>
          hibi に連携済みの約定（約定日・数量・約定単価・約定金額）を新しい順に表示します。証券口座の約定履歴と見比べて、どこまで連携済みかの確認用です。
        </div>
      </div>

      {/* 最終連携ライン（どこまで反映済みか） */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
        <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 10, padding: 12 }}>
          <div style={{ fontSize: 11, color: '#166534', fontWeight: 700 }}>📌 最終連携済みの約定（ここまで反映済み）</div>
          {latestTrade ? (
            (() => {
              const cur = latestTrade.currency || (classifyMarketGroup(latestTrade.symbol, latestTrade.market) === 'jp' ? 'JPY' : 'USD');
              const total = latestTrade.totalAmount ?? latestTrade.quantity * latestTrade.unitPrice;
              const sc = scenarioBySymbol.get(latestTrade.symbol.toUpperCase());
              return (
                <div style={{ marginTop: 4, display: 'grid', gap: 2 }}>
                  <div style={{ fontSize: 15, fontWeight: 'bold', color: '#14532d' }}>
                    {latestTrade.tradeDate} — {latestTrade.name || sc?.name || latestTrade.symbol} ({latestTrade.symbol})
                  </div>
                  <div style={{ fontSize: 12, color: '#166534', fontWeight: 600 }}>
                    {latestTrade.side === 'SELL' ? '売却' : '買付'} {latestTrade.quantity}株 × {formatUnitPrice(latestTrade.unitPrice, cur)} ＝ {formatMoney(total, cur)}
                  </div>
                </div>
              );
            })()
          ) : (
            <div style={{ fontSize: 12, color: '#475569', marginTop: 4 }}>
              まだ約定明細（<code>stock_trades</code>）は登録されていません。
            </div>
          )}
        </div>

        <div style={{ background: 'white', border: '1px solid #e2e8f0', borderRadius: 10, padding: 12 }}>
          <div style={{ fontSize: 11, color: '#64748b', fontWeight: 600 }}>連携済み約定の件数</div>
          <div style={{ fontSize: 20, fontWeight: 'bold', color: '#0f172a', marginTop: 2 }}>
            {sortedTrades.length} 件{' '}
            <span style={{ fontSize: 12, color: '#64748b', fontWeight: 500 }}>（{uniqueSymbols}銘柄）</span>
          </div>
          {holdingsWithoutTrades.length > 0 && (
            <div style={{ fontSize: 11, color: '#b45309', marginTop: 2 }}>
              ※ 明細未連携の保有銘柄: {holdingsWithoutTrades.length}銘柄
            </div>
          )}
        </div>
      </div>

      {/* フィルタ */}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        {(
          [
            { id: 'all', label: `すべて (${sortedTrades.length})` },
            {
              id: 'jp',
              label: `🇯🇵 日本株 (${sortedTrades.filter((t) => classifyMarketGroup(t.symbol, t.market, t.currency) === 'jp').length})`,
            },
            {
              id: 'us',
              label: `🇺🇸 米国株 (${sortedTrades.filter((t) => classifyMarketGroup(t.symbol, t.market, t.currency) === 'us').length})`,
            },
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
          placeholder="銘柄・ティッカー・メモで検索..."
          style={{
            marginLeft: 'auto',
            fontSize: 12,
            padding: '5px 10px',
            borderRadius: 8,
            border: '1px solid #cbd5e1',
            minWidth: 190,
          }}
        />
      </div>

      {/* 約定テーブル */}
      {filteredTrades.length === 0 ? (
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
          連携済みの約定履歴はまだありません。証券口座の約定履歴を連携するとここに日付順で表示されます。
        </div>
      ) : (
        <div style={{ background: 'white', border: '1px solid #e2e8f0', borderRadius: 10, overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead>
              <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0', color: '#475569' }}>
                <th style={{ textAlign: 'left', padding: '9px 12px', whiteSpace: 'nowrap' }}>約定日</th>
                <th style={{ textAlign: 'left', padding: '9px 12px', whiteSpace: 'nowrap' }}>銘柄</th>
                <th style={{ textAlign: 'center', padding: '9px 12px', whiteSpace: 'nowrap' }}>売買</th>
                <th style={{ textAlign: 'right', padding: '9px 12px', whiteSpace: 'nowrap' }}>数量</th>
                <th style={{ textAlign: 'right', padding: '9px 12px', whiteSpace: 'nowrap' }}>約定単価</th>
                <th style={{ textAlign: 'right', padding: '9px 12px', whiteSpace: 'nowrap' }}>約定金額</th>
                <th style={{ textAlign: 'right', padding: '9px 12px', whiteSpace: 'nowrap' }}>手数料</th>
                <th style={{ textAlign: 'right', padding: '9px 12px', whiteSpace: 'nowrap' }}>為替</th>
                <th style={{ textAlign: 'left', padding: '9px 12px', whiteSpace: 'nowrap' }}>メモ</th>
              </tr>
            </thead>
            <tbody>
              {filteredTrades.map((t, idx) => {
                const grp = classifyMarketGroup(t.symbol, t.market, t.currency);
                const cur = t.currency || (grp === 'jp' ? 'JPY' : 'USD');
                const total = t.totalAmount ?? t.quantity * t.unitPrice;
                const sc = scenarioBySymbol.get(t.symbol.toUpperCase());
                const isSell = t.side === 'SELL';
                return (
                  <tr key={t.id || `${t.tradeDate}_${t.symbol}_${idx}`} style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td style={{ padding: '9px 12px', fontWeight: 700, color: '#0f172a', whiteSpace: 'nowrap' }}>
                      {t.tradeDate}
                    </td>
                    <td style={{ padding: '9px 12px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span
                          style={{
                            fontSize: 10,
                            fontWeight: 'bold',
                            padding: '1px 6px',
                            borderRadius: 999,
                            background: grp === 'jp' ? '#fef2f2' : '#eff6ff',
                            color: grp === 'jp' ? '#b91c1c' : '#1d4ed8',
                            border: `1px solid ${grp === 'jp' ? '#fecaca' : '#bfdbfe'}`,
                          }}
                        >
                          {grp === 'jp' ? '🇯🇵' : '🇺🇸'} {t.symbol}
                        </span>
                        <span style={{ fontWeight: 600, color: '#0f172a' }}>{t.name || sc?.name || ''}</span>
                      </div>
                    </td>
                    <td style={{ padding: '9px 12px', textAlign: 'center', whiteSpace: 'nowrap' }}>
                      <span
                        style={{
                          display: 'inline-block',
                          whiteSpace: 'nowrap',
                          fontSize: 10,
                          fontWeight: 'bold',
                          padding: '2px 8px',
                          borderRadius: 999,
                          background: isSell ? '#fee2e2' : '#dcfce7',
                          color: isSell ? '#991b1b' : '#166534',
                        }}
                      >
                        {isSell ? '売付' : '買付'}
                      </span>
                    </td>
                    <td style={{ padding: '9px 12px', textAlign: 'right', fontWeight: 600, whiteSpace: 'nowrap' }}>
                      {t.quantity.toLocaleString()}株
                    </td>
                    <td style={{ padding: '9px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                      {formatUnitPrice(t.unitPrice, cur)}
                    </td>
                    <td style={{ padding: '9px 12px', textAlign: 'right', fontWeight: 700, color: '#0f172a', whiteSpace: 'nowrap' }}>
                      <div>{formatMoney(total, cur)}</div>
                      {typeof t.totalAmountJpy === 'number' && cur !== 'JPY' && (
                        <div style={{ fontSize: 11, fontWeight: 500, color: '#64748b' }}>
                          ¥{Math.round(t.totalAmountJpy).toLocaleString()}
                        </div>
                      )}
                    </td>
                    <td style={{ padding: '9px 12px', textAlign: 'right', color: '#475569', whiteSpace: 'nowrap' }}>
                      {typeof t.fee === 'number' ? formatMoney(t.fee, cur) : '—'}
                    </td>
                    <td style={{ padding: '9px 12px', textAlign: 'right', color: '#475569', whiteSpace: 'nowrap' }}>
                      {typeof t.fxRate === 'number' ? `¥${t.fxRate.toFixed(2)}` : '—'}
                    </td>
                    <td style={{ padding: '9px 12px', color: '#475569' }}>
                      {[t.broker, t.note].filter(Boolean).join(' / ') || '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* 明細未登録の保有銘柄（合計値のみ反映中） */}
      {holdingsWithoutTrades.length > 0 && (
        <section
          style={{
            background: '#fffbeb',
            border: '1px solid #fde68a',
            borderRadius: 10,
            padding: 12,
            display: 'grid',
            gap: 8,
          }}
        >
          <div style={{ fontSize: 12, fontWeight: 'bold', color: '#92400e' }}>
            ⚠️ 約定明細が未連携の保有銘柄（現在は合計数量・平均単価のみ反映中：{holdingsWithoutTrades.length}銘柄）
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {holdingsWithoutTrades.map((sc) => (
              <span
                key={sc.id || sc.symbol}
                style={{
                  fontSize: 11,
                  background: 'white',
                  border: '1px solid #fcd34d',
                  borderRadius: 8,
                  padding: '3px 8px',
                  color: '#78350f',
                }}
              >
                <strong>{sc.symbol}</strong> ({sc.name})：{sc.holdingQuantity || '数量未設定'} / 平均 {sc.averageCost || '単価未設定'}
              </span>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
