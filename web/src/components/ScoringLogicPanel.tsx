interface ScoringLogicPanelProps {
  onOpenGuide?: () => void;
}

export function ScoringLogicPanel({ onOpenGuide }: ScoringLogicPanelProps) {
  return (
    <div
      style={{
        background: '#f8fafc',
        border: '1px solid #cbd5e1',
        borderRadius: 10,
        padding: '10px 14px',
        marginBottom: 14,
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: 10,
        flexWrap: 'wrap',
      }}
    >
      <div style={{ display: 'grid', gap: 2 }}>
        <span style={{ fontSize: 13, fontWeight: 'bold', color: '#0f172a' }}>
          📖 ゲート＋100点スコアの見方（お試し買い 60+ / 本買い 70+）
        </span>
        <span style={{ fontSize: 11, color: '#475569' }}>
          🚫 ゲートNG（即見送り） ／ 🟢 高い点 ／ 🟡 ふつう ／ ⚪ 低い点
        </span>
      </div>
      {onOpenGuide && (
        <button
          type="button"
          onClick={onOpenGuide}
          style={{
            fontSize: 12,
            fontWeight: 'bold',
            color: '#4338ca',
            background: '#eef2ff',
            border: '1px solid #c7d2fe',
            borderRadius: 8,
            padding: '5px 12px',
            cursor: 'pointer',
          }}
        >
          📖 見方ガイドを開く →
        </button>
      )}
    </div>
  );
}
