import { SignalDiagram, SignalDiagramId } from '../components/SignalDiagram';

interface StockGuidePageProps {
  onOpenReports?: () => void;
  onOpenScenarios?: () => void;
}

interface SignalDoc {
  id: SignalDiagramId;
  name: string;
  kind: 'BULL' | 'BEAR' | 'NEUTRAL';
  desc: string;
}

const SIGNAL_GROUPS: { title: string; items: SignalDoc[] }[] = [
  {
    title: '📈 移動平均線系（トレンド・クロス）',
    items: [
      {
        id: 'gc',
        name: 'ゴールデンクロス（5/25日・50/200日）',
        kind: 'BULL',
        desc: '短期線が長期線を下から上へ突き抜けた上昇転換サイン。5/25日は短期の反発初動、50/200日は中長期の上昇トレンド入りを示唆。',
      },
      {
        id: 'dc',
        name: 'デッドクロス（5/25日・50/200日）',
        kind: 'BEAR',
        desc: '短期線が長期線を上から下へ割り込んだ下落転換サイン。買いたい金額圏内でも、サイズを半分に抑えるなど慎重に対応。',
      },
      {
        id: 'perfect_order',
        name: 'パーフェクトオーダー（上昇 / 下降）',
        kind: 'NEUTRAL',
        desc: '5日・20日・50日移動平均線が上から（または下から）順番に綺麗に並んだ強いトレンド状態。上昇は順調、下降は逆張り注意。',
      },
    ],
  },
  {
    title: '🕯️ 酒田五法（ローソク足の反転・継続サイン）',
    items: [
      {
        id: 'akasanpei',
        name: '赤三兵',
        kind: 'BULL',
        desc: '陽線が3営業日連続で終値・安値を切り上げる強い買いサイン。底値圏で出ると反発開始の信頼度が高い。',
      },
      {
        id: 'kurosanpei',
        name: '黒三兵（三羽烏）',
        kind: 'BEAR',
        desc: '陰線が3営業日連続で終値・高値を切り下げる強い売り圧力サイン。高値圏や下落初動では警戒。',
      },
      {
        id: 'akenomyojo',
        name: '三川明けの明星',
        kind: 'BULL',
        desc: '大陰線 → 小さなローソク足（迷い） → 大陽線と続く代表的な底打ち反転パターン。',
      },
      {
        id: 'yoinomyojo',
        name: '三川宵の明星',
        kind: 'BEAR',
        desc: '大陽線 → 小さなローソク足 → 大陰線と続く天井圏の反転警戒パターン。',
      },
      {
        id: 'sanku',
        name: '三空叩き込み / 三空踏み上げ',
        kind: 'NEUTRAL',
        desc: '3日連続で窓（ギャップ）を空けて急落（叩き込み＝行き過ぎ反発警戒）または急騰（踏み上げ＝短期過熱警戒）した状態。',
      },
      {
        id: 'tsutsumi',
        name: '陽の包み足 / 陰の包み足',
        kind: 'NEUTRAL',
        desc: '前日のローソク足の実体を翌日の逆方向の足が丸ごと包み込む形。陽の包み足は強い買い転換、陰の包み足は売り転換の兆候。',
      },
      {
        id: 'harami',
        name: 'ハラミ足（勢い一服）',
        kind: 'NEUTRAL',
        desc: '前日の高値〜安値の値幅の中にすっぽり収まる小さな足。下落の勢いが止まり、次の方向へ動き出す前兆。',
      },
      {
        id: 'pinbar',
        name: '長い下ヒゲ（買い支え） / 長い上ヒゲ（上値重い）',
        kind: 'NEUTRAL',
        desc: '長い下ヒゲは安値で強い買い戻しが入った底堅さ（📈）、長い上ヒゲは高値で戻り売りに押された重さ（⚠️）を示す。',
      },
    ],
  },
  {
    title: '🔎 チャートパターン・ボラティリティ・出来高・水準',
    items: [
      {
        id: 'bb_reenter',
        name: 'ボリバン -2σ内復帰',
        kind: 'BULL',
        desc: 'ボリンジャーバンド -2σ の外へ急落したあと終値でバンド内へ戻った状態。急落（バンドウォーク）一服の機械的サイン。',
      },
      {
        id: 'bb_overheat',
        name: 'ボリバン +2σ突破（過熱）',
        kind: 'BEAR',
        desc: '統計的な上限（+2σ）を上抜けた短期過熱状態。新規の飛びつきは避け、押し目を待つのが無難。',
      },
      {
        id: 'bb_squeeze',
        name: 'ボリバンスクイーズ（エネルギー蓄積）',
        kind: 'NEUTRAL',
        desc: 'バンド幅が極端に狭まり値動きが静かになった状態。次の大きなトレンド（上抜け・下抜け）の前兆。',
      },
      {
        id: 'macd_cross',
        name: 'MACD 買いクロス / 売りクロス',
        kind: 'NEUTRAL',
        desc: 'MACD線がシグナル線を上抜けると勢い好転（📈）、下抜けると勢い減速（⚠️）。移動平均線よりやや早めに反応する。',
      },
      {
        id: 'vcp',
        name: 'VCP収縮（値幅・出来高減）',
        kind: 'NEUTRAL',
        desc: '直近の値幅と出来高がともに細って「売り枯れ」が進んでいる状態。買いたい金額圏内なら静かに仕込みやすい好機。',
      },
      {
        id: 'double_bottom',
        name: 'ダブルボトム（W字） / ダブルトップ（M字）',
        kind: 'NEUTRAL',
        desc: '近い水準で2回底を打って反発する W字（📈底打ち）と、2回高値で跳ね返される M字（⚠️天井警戒）。',
      },
      {
        id: 'obv_div',
        name: 'OBV 強気ダイバージェンス',
        kind: 'BULL',
        desc: '株価はまだ安値圏なのに出来高の累積（OBV）が切り上がっている状態。大口投資家が静かに買い集めている兆候。',
      },
      {
        id: 'fibo',
        name: 'フィボナッチ押し目圏（38.2% / 50.0% / 61.8%）',
        kind: 'NEUTRAL',
        desc: '直近の上昇幅に対する代表的な押し目比率の付近にいる状態。多くの投資家が意識する支持帯の目安。',
      },
    ],
  },
];

export function StockGuidePage({ onOpenReports, onOpenScenarios }: StockGuidePageProps) {
  return (
    <div style={{ display: 'grid', gap: 18, maxWidth: 940 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ margin: '0 0 4px 0', fontSize: 20, display: 'flex', alignItems: 'center', gap: 8 }}>
            <span>📖</span> 株シナリオ＆買い時・テクニカルサインの見方ガイド
          </h2>
          <p style={{ margin: 0, fontSize: 13, color: '#64748b' }}>
            「3つの除外ゲート × 買いたい金額」のシンプル判定と、テクニカルサインによるサイズ・指値調整の考え方をまとめました。
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {onOpenScenarios && (
            <button
              type="button"
              onClick={onOpenScenarios}
              style={{
                background: '#eff6ff',
                color: '#1d4ed8',
                border: '1px solid #bfdbfe',
                borderRadius: 8,
                padding: '6px 12px',
                fontSize: 12,
                fontWeight: 'bold',
                cursor: 'pointer',
              }}
            >
              📊 監視・保有シナリオへ
            </button>
          )}
          {onOpenReports && (
            <button
              type="button"
              onClick={onOpenReports}
              style={{
                background: '#f5f3ff',
                color: '#6d28d9',
                border: '1px solid #ddd6fe',
                borderRadius: 8,
                padding: '6px 12px',
                fontSize: 12,
                fontWeight: 'bold',
                cursor: 'pointer',
              }}
            >
              🤖 AI分析レポートへ
            </button>
          )}
        </div>
      </div>

      {/* 1. 全体の流れ */}
      <section
        style={{
          background: 'white',
          border: '1px solid #e2e8f0',
          borderRadius: 12,
          padding: 18,
          display: 'grid',
          gap: 12,
        }}
      >
        <h3 style={{ margin: 0, fontSize: 16, color: '#0f172a' }}>1. 基本の使い方（3ステップ）</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
          {[
            {
              step: 'STEP 1',
              title: '気になる株を Watch 登録',
              desc: '月曜 08:43 の週次レポート（yfinance裏取り＋自己批判ループ済み）からチェックを入れるか、手動登録します。',
              bg: '#eff6ff',
              border: '#bfdbfe',
              color: '#1e40af',
            },
            {
              step: 'STEP 2',
              title: '相場前に自動チェック（日本 08:15 / 米国 22:00）',
              desc: 'yfinance の確定株価・テクニカルと最新ニュースを照合し、「3ゲート × 買いたい金額」で判定＋アクション提案を出します。',
              bg: '#dcfce7',
              border: '#86efac',
              color: '#166534',
            },
            {
              step: 'STEP 3',
              title: '買ったらステップにチェック',
              desc: '購入済みステップにチェックを入れると「💼 保有中」に切り替わり、以降は買い増し・利確・撤退を監視します。',
              bg: '#fef3c7',
              border: '#fde68a',
              color: '#92400e',
            },
          ].map((item) => (
            <div
              key={item.step}
              style={{
                background: item.bg,
                border: `1px solid ${item.border}`,
                borderRadius: 10,
                padding: 12,
              }}
            >
              <div style={{ fontSize: 11, fontWeight: 'bold', color: item.color }}>{item.step}</div>
              <div style={{ fontSize: 14, fontWeight: 'bold', color: '#0f172a', margin: '3px 0 6px' }}>
                {item.title}
              </div>
              <div style={{ fontSize: 12, color: '#334155', lineHeight: 1.55 }}>{item.desc}</div>
            </div>
          ))}
        </div>
      </section>

      {/* 2. ベース判定：3つの除外ゲート × 買いたい金額 */}
      <section
        style={{
          background: 'white',
          border: '1px solid #e2e8f0',
          borderRadius: 12,
          padding: 18,
          display: 'grid',
          gap: 14,
        }}
      >
        <h3 style={{ margin: 0, fontSize: 16, color: '#0f172a' }}>2. ベース判定：3つの除外ゲート × 買いたい金額</h3>
        <div
          style={{
            background: '#fef2f2',
            border: '1px solid #fecaca',
            borderRadius: 10,
            padding: 12,
            display: 'grid',
            gap: 6,
          }}
        >
          <div style={{ fontSize: 13, fontWeight: 'bold', color: '#991b1b' }}>
            🚫 第1段階：3つの除外ゲート（1つでも NG なら無条件で買わない）
          </div>
          <div style={{ fontSize: 12, color: '#7f1d1d' }}>
            <strong>• 前提ゲート（バイパス不可）：</strong>通期ガイダンス下方修正・業績悪化・不祥事などで投資シナリオが崩壊 → 保有中は <code>SELL</code>、Watchは <code>DROP</code>。
          </div>
          <div style={{ fontSize: 12, color: '#7f1d1d' }}>
            <strong>• イベントゲート（バイパス不可）：</strong>3営業日以内に個別決算・大型ロックアップ解除・公募増資などがある → 見送り（FOMC・CPI 等の定例マクロのみでは見送らない）。
          </div>
          <div style={{ fontSize: 12, color: '#7f1d1d' }}>
            <strong>• 落ちるナイフゲート：</strong>直近安値を割り込み大陰線や出来高急増で続落中 → 見送り。<strong>「2営業日連続の安値不更新」「長い下ヒゲ・ハラミ足・陽線」「売り枯れ（出来高減）」「RSI上向き反転」</strong>のいずれかで解除（5日線完全上抜けは待たない）。
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
          {[
            {
              title: '🎯 買いたい金額以下（IN_ZONE）',
              desc: '3ゲート通過＋目標上限 0% 以下 → BUY / ADD（本買い好機）',
              bg: '#dcfce7',
              border: '#86efac',
              color: '#166534',
            },
            {
              title: '🟡 目標上限 +3%以内（NEAR_ZONE）',
              desc: '3ゲート通過＋わずかに上 → お試し買い・または買いたい金額に指値',
              bg: '#e0f2fe',
              border: '#7dd3fc',
              color: '#0369a1',
            },
            {
              title: '✋ 目標上限 +3%超（ABOVE_ZONE）',
              desc: '高値追い禁止 → どれだけ好調でも HOLD / WATCH（押し目待ち）',
              bg: '#f1f5f9',
              border: '#cbd5e1',
              color: '#475569',
            },
          ].map((t) => (
            <div
              key={t.title}
              style={{
                background: t.bg,
                border: `1px solid ${t.border}`,
                borderRadius: 10,
                padding: 12,
              }}
            >
              <div style={{ fontSize: 13, fontWeight: 'bold', color: t.color, marginBottom: 4 }}>{t.title}</div>
              <div style={{ fontSize: 12, color: '#334155', lineHeight: 1.5 }}>{t.desc}</div>
            </div>
          ))}
        </div>
      </section>

      {/* 3. テクニカルサインを使ったアクション提案の考え方 */}
      <section
        style={{
          background: 'white',
          border: '1px solid #e2e8f0',
          borderRadius: 12,
          padding: 18,
          display: 'grid',
          gap: 12,
        }}
      >
        <h3 style={{ margin: 0, fontSize: 16, color: '#0f172a' }}>3. テクニカルサイン × アクション提案のルール</h3>
        <p style={{ margin: 0, fontSize: 13, color: '#334155', lineHeight: 1.6 }}>
          <strong>「買う／買わない」はベース（3ゲート × 買いたい金額）で決め、検出サインは『買う量（フル / 半分）』と『買い方（成行 / 指値）』の微調整に使います。</strong>
          各銘柄カードに表示される「💡 アクション提案」は以下のマトリクスから自動生成されます。
        </p>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead>
              <tr style={{ background: '#f8fafc', borderBottom: '2px solid #cbd5e1' }}>
                <th style={{ textAlign: 'left', padding: '8px 10px', color: '#0f172a' }}>ベース（3ゲート通過後）</th>
                <th style={{ textAlign: 'left', padding: '8px 10px', color: '#047857' }}>📈 強気サインあり</th>
                <th style={{ textAlign: 'left', padding: '8px 10px', color: '#1d4ed8' }}>サインなし / 🔎 収縮・節目</th>
                <th style={{ textAlign: 'left', padding: '8px 10px', color: '#b91c1c' }}>⚠️ 警戒サインあり</th>
              </tr>
            </thead>
            <tbody>
              <tr style={{ borderBottom: '1px solid #e2e8f0' }}>
                <td style={{ padding: '8px 10px', fontWeight: 'bold', color: '#166534' }}>🎯 買いたい金額以下</td>
                <td style={{ padding: '8px 10px', background: '#f0fdf4' }}>🚀 予定枠フル(100%)で本買い</td>
                <td style={{ padding: '8px 10px' }}>🎯 予定枠どおり(80〜100%)</td>
                <td style={{ padding: '8px 10px', background: '#fffbeb' }}>⚖️ 半分(50%)打診 or 少し下に指値</td>
              </tr>
              <tr style={{ borderBottom: '1px solid #e2e8f0' }}>
                <td style={{ padding: '8px 10px', fontWeight: 'bold', color: '#0369a1' }}>🟡 目標上限 +3%以内</td>
                <td style={{ padding: '8px 10px', background: '#f0fdf4' }}>🌱 半分(50%)で今乗る＋残り指値</td>
                <td style={{ padding: '8px 10px' }}>📝 買いたい金額に指値して待つ</td>
                <td style={{ padding: '8px 10px', background: '#fef2f2' }}>✋ 見送り（買いたい金額まで待つ）</td>
              </tr>
              <tr>
                <td style={{ padding: '8px 10px', fontWeight: 'bold', color: '#475569' }}>✋ 目標上限 +3%超</td>
                <td style={{ padding: '8px 10px', color: '#475569' }}>✋ 買わない（保有の安心材料）</td>
                <td style={{ padding: '8px 10px', color: '#475569' }}>✋ 買わない（押し目待ち）</td>
                <td style={{ padding: '8px 10px', color: '#991b1b' }}>✋ 買わない（過熱・一部利確検討）</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* 4. 検出テクニカルサインの説明一覧 */}
      <section
        style={{
          background: 'white',
          border: '1px solid #e2e8f0',
          borderRadius: 12,
          padding: 18,
          display: 'grid',
          gap: 14,
        }}
      >
        <h3 style={{ margin: 0, fontSize: 16, color: '#0f172a' }}>4. 検出されるテクニカルサインの見方（全種解説）</h3>
        <p style={{ margin: 0, fontSize: 12, color: '#64748b' }}>
          すべて <code>yfinance</code> の確定日足データから機械検出されます（📈＝強気・買い優勢 / ⚠️＝警戒・過熱・弱気 / 🔎＝収縮・節目）。
        </p>
        {SIGNAL_GROUPS.map((grp) => (
          <div key={grp.title} style={{ display: 'grid', gap: 8 }}>
            <div style={{ fontSize: 14, fontWeight: 'bold', color: '#0f172a' }}>{grp.title}</div>
            <div style={{ display: 'grid', gap: 6 }}>
              {grp.items.map((sig) => {
                const isBull = sig.kind === 'BULL';
                const isBear = sig.kind === 'BEAR';
                return (
                  <div
                    key={sig.name}
                    style={{
                      background: isBull ? '#f0fdf4' : isBear ? '#fef2f2' : '#f8fafc',
                      border: `1px solid ${isBull ? '#bbf7d0' : isBear ? '#fecaca' : '#e2e8f0'}`,
                      borderRadius: 8,
                      padding: '8px 10px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                      flexWrap: 'wrap',
                    }}
                  >
                    <SignalDiagram id={sig.id} />
                    <div style={{ display: 'grid', gap: 3, flex: 1, minWidth: 200 }}>
                      <div
                        style={{
                          fontSize: 12,
                          fontWeight: 'bold',
                          color: isBull ? '#047857' : isBear ? '#b91c1c' : '#1e3a8a',
                        }}
                      >
                        {isBull ? '📈' : isBear ? '⚠️' : '🔎'} {sig.name}
                      </div>
                      <div style={{ fontSize: 12, color: '#334155', lineHeight: 1.5 }}>{sig.desc}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </section>

      {/* 5. 判定バッジの意味一覧 */}
      <section
        style={{
          background: 'white',
          border: '1px solid #e2e8f0',
          borderRadius: 12,
          padding: 18,
          display: 'grid',
          gap: 10,
        }}
      >
        <h3 style={{ margin: 0, fontSize: 16, color: '#0f172a' }}>5. 判定バッジの意味一覧</h3>
        <div style={{ display: 'grid', gap: 8 }}>
          {[
            { badge: '🚀 BUY（初回買い好機）', desc: '未保有（Watch）銘柄が3ゲートを通過し、買いたい金額圏内（または+3%以内のお試し圏）に到達。通知が届きます。', bg: '#dcfce7', color: '#166534' },
            { badge: '➕ ADD（買い増し好機）', desc: '保有中銘柄が3ゲートを通過し、買いたい金額圏内（または+3%以内のお試し圏）に到達。通知が届きます。', bg: '#dcfce7', color: '#166534' },
            { badge: '✋ HOLD / WATCH（様子見・待機）', desc: '前提は維持されていますが、買いたい金額より +3% 超高いか、イベント直前・落ちるナイフで待機中。', bg: '#f1f5f9', color: '#475569' },
            { badge: '⚠️ TRIM（一部利確・縮小検討）', desc: '目標株価到達や短期過熱、または軽微な逆風により一部利確・縮小を検討するサイン。', bg: '#fef3c7', color: '#92400e' },
            { badge: '🚨 SELL（撤退売り推奨）', desc: '下方修正・業績悪化で投資前提が崩壊した場合の撤退アラート（単なる地合い連れ安では出ません）。', bg: '#fee2e2', color: '#991b1b' },
            { badge: '🗑️ DROP（Watch除外提案）', desc: '未保有銘柄で前提崩壊や構造的逆風が発生した場合の除外提案。', bg: '#f1f5f9', color: '#64748b' },
          ].map((row) => (
            <div
              key={row.badge}
              style={{
                display: 'flex',
                gap: 10,
                alignItems: 'center',
                flexWrap: 'wrap',
                padding: '6px 8px',
                borderRadius: 8,
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
              }}
            >
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 'bold',
                  background: row.bg,
                  color: row.color,
                  borderRadius: 999,
                  padding: '2px 10px',
                  minWidth: 180,
                }}
              >
                {row.badge}
              </span>
              <span style={{ fontSize: 12, color: '#334155', flex: 1 }}>{row.desc}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
