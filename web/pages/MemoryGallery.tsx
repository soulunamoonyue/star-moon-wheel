import { ArrowLeft, BookOpen, Download, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { CompanionPreset, WheelMemoryRecord } from '../../shared/types';
import { api } from '../api';

interface MemoryGalleryProps {
  companionPresets: CompanionPreset[];
  onBack: () => void;
}

export function MemoryGallery({
  companionPresets,
  onBack,
}: MemoryGalleryProps) {
  const [selectedId, setSelectedId] = useState<string>('all');
  const [memories, setMemories] = useState<WheelMemoryRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listMemories(
        selectedId === 'all' ? undefined : selectedId,
      );
      setMemories(res.memories);
    } finally {
      setLoading(false);
    }
  }, [selectedId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const activeCompanion = companionPresets.find((c) => c.id === selectedId);

  return (
    <div className="page-shell">
      <div
        className="row"
        style={{ justifyContent: 'space-between', marginBottom: 18, flexWrap: 'wrap' }}
      >
        <div className="row" style={{ gap: 10 }}>
          <button type="button" className="btn" onClick={onBack}>
            <ArrowLeft size={15} />
            返回大厅
          </button>
          <h1 style={{ margin: 0, fontSize: 22, display: 'flex', alignItems: 'center', gap: 8 }}>
            <BookOpen size={20} color="var(--star-cyan)" />
            识月球记忆手记馆
          </h1>
        </div>
        <div className="row" style={{ gap: 8 }}>
          {selectedId !== 'all' && (
            <a
              className="btn btn-primary"
              href={api.getLorebookUrl(selectedId)}
              download={`star-moon-wheel-${selectedId}-lorebook.json`}
              style={{ textDecoration: 'none' }}
            >
              <Download size={15} />
              导出 {activeCompanion?.name ?? selectedId} SillyTavern Lorebook
            </a>
          )}
          <button type="button" className="btn" onClick={() => void refresh()}>
            <RefreshCw size={14} />
            刷新
          </button>
        </div>
      </div>

      <div className="row" style={{ gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
        <button
          type="button"
          className={`btn btn-sm ${selectedId === 'all' ? 'btn-primary' : ''}`}
          onClick={() => setSelectedId('all')}
        >
          全部伴侣记忆
        </button>
        {companionPresets.map((c) => (
          <button
            type="button"
            key={c.id}
            className={`btn btn-sm ${selectedId === c.id ? 'btn-primary' : ''}`}
            onClick={() => setSelectedId(c.id)}
          >
            {c.avatarEmoji} {c.name}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="card" style={{ padding: 32, textAlign: 'center' }} >
          正在翻阅星月档案…
        </div>
      ) : memories.length === 0 ? (
        <div className="card" style={{ padding: 36, textAlign: 'center', color: 'var(--text-muted)' }}>
          暂无这一分类的对局记忆手记。完成任意一局《星月转盘》后，AI 伴侣会自动写下第一人称手记，并在下一局开局时提起哦！
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {memories.map((m) => (
            <div key={`${m.companionId}_${m.gameId}`} className="card diary-card">
              <div
                className="row"
                style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}
              >
                <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: 15, color: 'var(--moon-gold)' }}>
                    {m.companionName}
                  </strong>
                  <span className="badge badge-gold">第 {m.placement} 名</span>
                  <span className="badge">
                    {m.mode === 'star_rush' ? '⭐ 摘星竞速' : '🏰 星城大亨'}
                  </span>
                  <span className="badge">
                    ⭐ {m.stars} · 🪙 {m.coins}
                  </span>
                  <span className="muted" style={{ fontSize: 12 }}>
                    {m.playedAt.slice(0, 16).replace('T', ' ')} · 胜者：{m.winnerName}
                  </span>
                </div>
                <a
                  className="btn btn-sm"
                  href={api.getLorebookUrl(m.companionId)}
                  download={`star-moon-wheel-${m.companionId}-lorebook.json`}
                  style={{ textDecoration: 'none' }}
                >
                  <Download size={13} />
                  导出 Lorebook
                </a>
              </div>

              {(m.partnerNames.length > 0 || m.awards.length > 0) && (
                <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                  {m.partnerNames.map((p) => (
                    <span key={p} className="badge badge-rose">
                      💍 伴侣：{p}
                    </span>
                  ))}
                  {m.awards.map((a) => (
                    <span key={a} className="badge badge-cyan">
                      {a}
                    </span>
                  ))}
                </div>
              )}

              <div
                style={{
                  fontSize: 13.5,
                  lineHeight: 1.6,
                  color: '#f1f5f9',
                  padding: '8px 10px',
                  borderRadius: 10,
                  background: 'rgba(15, 23, 42, 0.65)',
                }}
              >
                {m.diaryMarkdown}
              </div>

              {m.highlights.length > 0 && (
                <div className="muted" style={{ fontSize: 12 }}>
                  名场面摘录：{m.highlights.join(' ｜ ')}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
