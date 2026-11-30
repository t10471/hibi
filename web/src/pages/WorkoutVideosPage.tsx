import { useMemo, useState } from 'react';
import { useWorkoutVideoBriefs } from '../hooks/useWorkoutVideoBriefs';

function formatJst(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('ja-JP', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function WorkoutVideosPage() {
  const { briefs, loading, deleteBrief } = useWorkoutVideoBriefs();
  const [channelFilter, setChannelFilter] = useState<string>('ALL');

  const channels = useMemo(() => {
    const seen = new Set<string>();
    for (const b of briefs) {
      if (b.channelName) seen.add(b.channelName);
    }
    return Array.from(seen);
  }, [briefs]);

  const filtered = useMemo(() => {
    if (channelFilter === 'ALL') return briefs;
    return briefs.filter((b) => b.channelName === channelFilter);
  }, [briefs, channelFilter]);

  if (loading) {
    return <div style={{ textAlign: 'center', padding: 40, color: '#64748b' }}>読み込み中...</div>;
  }

  return (
    <div>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 10,
          marginBottom: 14,
        }}
      >
        <div>
          <h2 style={{ margin: '0 0 4px 0', fontSize: 19 }}>📺 筋トレ YouTube 新着要約 ({briefs.length}件)</h2>
          <p style={{ margin: 0, fontSize: 12, color: '#64748b' }}>
            YouTubeフィットネス / 論文で解決 / パーカーフィットネス（Mac mini 毎日 20:30・07:50 JST 自動解析）
          </p>
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => setChannelFilter('ALL')}
            style={{
              background: channelFilter === 'ALL' ? '#1e293b' : '#e2e8f0',
              color: channelFilter === 'ALL' ? 'white' : '#334155',
              border: 'none',
              borderRadius: 999,
              padding: '5px 12px',
              fontSize: 12,
              fontWeight: channelFilter === 'ALL' ? 'bold' : 500,
              cursor: 'pointer',
            }}
          >
            すべて ({briefs.length})
          </button>
          {channels.map((ch) => {
            const active = channelFilter === ch;
            const count = briefs.filter((b) => b.channelName === ch).length;
            return (
              <button
                key={ch}
                type="button"
                onClick={() => setChannelFilter(ch)}
                style={{
                  background: active ? '#1e293b' : '#e2e8f0',
                  color: active ? 'white' : '#334155',
                  border: 'none',
                  borderRadius: 999,
                  padding: '5px 12px',
                  fontSize: 12,
                  fontWeight: active ? 'bold' : 500,
                  cursor: 'pointer',
                }}
              >
                {ch} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div
          style={{
            padding: 48,
            textAlign: 'center',
            background: '#f9fafb',
            borderRadius: 10,
            border: '1px dashed #cbd5e1',
            color: '#64748b',
          }}
        >
          <div style={{ fontSize: 32, marginBottom: 8 }}>📺</div>
          <div style={{ fontWeight: 'bold', marginBottom: 4 }}>まだ筋トレ動画の要約がありません</div>
          <div style={{ fontSize: 13 }}>
            Mac mini の定期実行（毎日 20:30 / 07:50 JST）で新着動画が要約されると、ここに表示されます。
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {filtered.map((b) => (
            <div
              key={b.videoId}
              style={{
                background: 'white',
                border: '1px solid #e2e8f0',
                borderRadius: 10,
                padding: 18,
                boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 8,
                  flexWrap: 'wrap',
                  marginBottom: 8,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span
                    style={{
                      fontSize: 11,
                      background: '#dbeafe',
                      color: '#1e40af',
                      padding: '2px 8px',
                      borderRadius: 6,
                      fontWeight: 'bold',
                    }}
                  >
                    {b.channelName}
                  </span>
                  {b.category && (
                    <span
                      style={{
                        fontSize: 11,
                        background: '#dcfce7',
                        color: '#166534',
                        padding: '2px 8px',
                        borderRadius: 6,
                        fontWeight: 'bold',
                      }}
                    >
                      {b.category}
                    </span>
                  )}
                  <span style={{ fontSize: 12, color: '#64748b' }}>{formatJst(b.published)}</span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {b.url.startsWith('https://') && (
                    <a
                      href={b.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        fontSize: 12,
                        color: '#2563eb',
                        fontWeight: 600,
                        textDecoration: 'none',
                      }}
                    >
                      YouTubeで開く ↗
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => void deleteBrief(b.videoId)}
                    title="要約を削除"
                    style={{
                      background: 'none',
                      border: 'none',
                      color: '#94a3b8',
                      cursor: 'pointer',
                      fontSize: 14,
                    }}
                  >
                    🗑️
                  </button>
                </div>
              </div>

              <h3 style={{ margin: '0 0 10px 0', fontSize: 16, color: '#0f172a' }}>{b.title}</h3>

              {b.summary && (
                <div
                  style={{
                    background: '#f8fafc',
                    borderRadius: 8,
                    padding: '10px 12px',
                    fontSize: 13,
                    color: '#1e293b',
                    whiteSpace: 'pre-wrap',
                    lineHeight: 1.6,
                    marginBottom: 10,
                  }}
                >
                  {b.summary}
                </div>
              )}

              {b.keyTakeaways.length > 0 && (
                <div style={{ marginBottom: 10 }}>
                  <div style={{ fontSize: 12, fontWeight: 'bold', color: '#1d4ed8', marginBottom: 4 }}>
                    ✅ 実践ポイント
                  </div>
                  <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: '#334155', lineHeight: 1.5 }}>
                    {b.keyTakeaways.map((p, idx) => (
                      <li key={idx}>{p}</li>
                    ))}
                  </ul>
                </div>
              )}

              {b.cautions.length > 0 && (
                <div
                  style={{
                    background: '#fef3c7',
                    border: '1px solid #fde68a',
                    borderRadius: 8,
                    padding: '8px 10px',
                    fontSize: 12,
                    color: '#92400e',
                    marginBottom: 10,
                  }}
                >
                  <strong>⚠️ 注意点:</strong> {b.cautions.join(' ／ ')}
                </div>
              )}

              {b.targetMusclesOrTopics.length > 0 && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {b.targetMusclesOrTopics.map((tag, idx) => (
                    <span
                      key={idx}
                      style={{
                        fontSize: 11,
                        background: '#f1f5f9',
                        color: '#475569',
                        border: '1px solid #cbd5e1',
                        borderRadius: 999,
                        padding: '2px 8px',
                      }}
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
