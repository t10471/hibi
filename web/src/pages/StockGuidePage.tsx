import { GATE_CONDITIONS, SCORE_AXES, SCORING_SAFETY_CAP_NOTE, SCORING_TIERS } from '../utils/verdictMeta';

interface StockGuidePageProps {
  onOpenReports?: () => void;
  onOpenScenarios?: () => void;
}

export function StockGuidePage({ onOpenReports, onOpenScenarios }: StockGuidePageProps) {
  return (
    <div style={{ display: 'grid', gap: 18, maxWidth: 920 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ margin: '0 0 4px 0', fontSize: 20, display: 'flex', alignItems: 'center', gap: 8 }}>
            <span>📖</span> 株シナリオ＆買い時スコアの見方ガイド
          </h2>
          <p style={{ margin: 0, fontSize: 13, color: '#64748b' }}>
            毎朝 AI が何をチェックして「今買うべきか / 待つか」を決めているかをわかりやすくまとめました。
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
              desc: '毎週月曜の AI 提案にチェックを入れるか、「新規シナリオ登録」から追加すると監視リストに入ります。',
              bg: '#eff6ff',
              border: '#bfdbfe',
              color: '#1e40af',
            },
            {
              step: 'STEP 2',
              title: '毎朝 08:17 にゲート判定＋100点採点',
              desc: '致命的なNGがないか先にチェックし、通過した銘柄を100点採点。60点以上でお試し買い、70点以上で本買い通知が届きます。',
              bg: '#dcfce7',
              border: '#86efac',
              color: '#166534',
            },
            {
              step: 'STEP 3',
              title: '実際に買ったらチェック',
              desc: '第1回の購入ステップにチェックを入れると「💼 保有中」に切り替わり、以降は買い増し・利確を監視します。',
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

      {/* 2. 100点スコアとバーの色の見方 */}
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
        <h3 style={{ margin: 0, fontSize: 16, color: '#0f172a' }}>2. 【第1段階】即見送りゲート条件＆「100点スコア」の見方</h3>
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
            🚫 先にチェックする「即見送りゲート条件」（1つでも該当したら無条件で見送り）
          </div>
          {GATE_CONDITIONS.map((g) => (
            <div key={g.axis} style={{ fontSize: 12, color: '#7f1d1d' }}>
              <strong>• {g.axis}：</strong>{g.desc}
            </div>
          ))}
          <div style={{ fontSize: 11, color: '#991b1b', marginTop: 2 }}>{SCORING_SAFETY_CAP_NOTE}</div>
        </div>

        <p style={{ margin: 0, fontSize: 13, color: '#334155', lineHeight: 1.6 }}>
          「目標買値まで安いときはチャートがまだ弱く、反発を確認したときは価格が少し上がる」というトレードオフを踏まえ、ゲートを通過した場合は <strong>60点〜をお試し買い圏、70点〜を本買い好機</strong> としています。
        </p>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
          {SCORING_TIERS.map((t) => (
            <div
              key={t.range}
              style={{
                background: t.bg,
                color: t.color,
                border: `1px solid ${t.border}`,
                borderRadius: 10,
                padding: 12,
              }}
            >
              <div style={{ fontSize: 14, fontWeight: 'bold' }}>{t.range}</div>
              <div style={{ fontSize: 13, fontWeight: 'bold', margin: '2px 0 4px' }}>{t.label}</div>
              <div style={{ fontSize: 12 }}>{t.detail}</div>
            </div>
          ))}
        </div>

        <div
          style={{
            background: '#f8fafc',
            border: '1px solid #cbd5e1',
            borderRadius: 10,
            padding: 14,
            display: 'grid',
            gap: 8,
          }}
        >
          <div style={{ fontSize: 13, fontWeight: 'bold', color: '#0f172a' }}>
            ゲージの色の意味（各項目の達成度）
          </div>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 12, color: '#334155' }}>
            <span>
              <strong style={{ color: '#16a34a' }}>🟢 緑（70%以上）:</strong> 合格レベル（足を引っ張っていない）
            </span>
            <span>
              <strong style={{ color: '#d97706' }}>🟡 オレンジ（50〜69%）:</strong> あと少し（条件が惜しい）
            </span>
            <span>
              <strong style={{ color: '#64748b' }}>⚪ グレー（50%未満）:</strong> ここが原因で今は待ち
            </span>
          </div>
          <div
            style={{
              background: 'white',
              border: '1px dashed #94a3b8',
              borderRadius: 8,
              padding: '10px 12px',
              fontSize: 12,
              color: '#1e293b',
              lineHeight: 1.6,
            }}
          >
            <strong>例：</strong> 総合 <strong>57/100点</strong>（あと13点で買い時）で、<strong>前提 16/20 (🟢)</strong> なのに <strong>価格 12/30 (⚪)</strong> の場合<br />
            → 「会社の業績や将来性（前提）は良いけれど、<strong>今の株価が狙い目より高すぎる（価格）</strong>ので、株価が下がるのを待つ状態」と読めます。
          </div>
        </div>
      </section>

      {/* 3. 5つのチェック項目 */}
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
        <h3 style={{ margin: 0, fontSize: 16, color: '#0f172a' }}>3. 5つの採点項目（合計 100点）</h3>
        <div style={{ display: 'grid', gap: 10 }}>
          {SCORE_AXES.map((ax) => (
            <div
              key={ax.key}
              style={{
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: 10,
                padding: '12px 14px',
                display: 'grid',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span
                  style={{
                    fontSize: 12,
                    fontWeight: 'bold',
                    background: '#1e293b',
                    color: 'white',
                    borderRadius: 6,
                    padding: '2px 9px',
                  }}
                >
                  {ax.label}（満点 {ax.max}点）
                </span>
                <span style={{ fontSize: 14, fontWeight: 'bold', color: '#0f172a' }}>
                  {ax.question}
                </span>
              </div>
              <div style={{ display: 'grid', gap: 4, fontSize: 12, lineHeight: 1.5 }}>
                <div style={{ color: '#166534', background: '#f0fdf4', borderRadius: 6, padding: '4px 8px' }}>
                  <strong>🟢 高い点</strong>：{ax.high}
                </div>
                <div style={{ color: '#92400e', background: '#fffbeb', borderRadius: 6, padding: '4px 8px' }}>
                  <strong>🟡 ふつう</strong>：{ax.mid}
                </div>
                <div style={{ color: '#475569', background: '#f1f5f9', borderRadius: 6, padding: '4px 8px' }}>
                  <strong>⚪ 低い点</strong>：{ax.low}
                </div>
              </div>
            </div>
          ))}
        </div>

        <div
          style={{
            background: '#fef3c7',
            border: '1px solid #fde68a',
            borderRadius: 8,
            padding: '10px 12px',
            fontSize: 12,
            color: '#92400e',
            lineHeight: 1.6,
          }}
        >
          <strong>⚠️ 安全ブレーキ（即見送りゲート・上限59点）</strong><br />
          {SCORING_SAFETY_CAP_NOTE}
        </div>
      </section>

      {/* 4. 判定ラベル一覧 */}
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
        <h3 style={{ margin: 0, fontSize: 16, color: '#0f172a' }}>4. 判定バッジの意味一覧</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 8, fontSize: 12 }}>
          {[
            { badge: '🚀 BUY（60+お試し / 70+本買い）', desc: '未保有銘柄の購入好機です（60〜69点はお試し少額、70点+は本買い）。通知が届きます。', bg: '#dcfce7', color: '#166534' },
            { badge: '➕ ADD（60+お試し / 70+本買い）', desc: '保有中銘柄の買い増し好機です（60〜69点はお試し少額、70点+は本買い）。通知が届きます。', bg: '#dcfce7', color: '#166534' },
            { badge: '✋ WATCH（59点以下 / ゲートNG）', desc: 'まだ買わずに様子見する状態です。あと何点かはスコアバーに出ます。', bg: '#fef3c7', color: '#92400e' },
            { badge: '💼 HOLD（保有継続）', desc: '保有中銘柄について、今は買い増しも売却もせずそのまま持つ状態です。', bg: '#e0f2fe', color: '#0369a1' },
            { badge: '⛔ TRIM（縮小・警戒）', desc: '保有中銘柄の前提が崩れたり過熱しすぎた時の利確・撤退検討サインです。', bg: '#fee2e2', color: '#991b1b' },
            { badge: '🗑️ DROP（削除提案）', desc: '未保有 Watch 銘柄の前提が崩れた時の候補入れ替え提案（削除は手動）。', bg: '#fee2e2', color: '#991b1b' },
          ].map((item) => (
            <div
              key={item.badge}
              style={{
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: 8,
                padding: 10,
                display: 'grid',
                gap: 4,
              }}
            >
              <span
                style={{
                  display: 'inline-block',
                  width: 'fit-content',
                  fontSize: 11,
                  fontWeight: 'bold',
                  background: item.bg,
                  color: item.color,
                  borderRadius: 6,
                  padding: '2px 8px',
                }}
              >
                {item.badge}
              </span>
              <span style={{ color: '#334155', lineHeight: 1.5 }}>{item.desc}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
