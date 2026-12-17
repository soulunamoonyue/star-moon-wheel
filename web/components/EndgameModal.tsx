import { BookOpen, Download, RotateCcw, Trophy } from 'lucide-react';
import { useState } from 'react';
import type {
  EndgameAward,
  StandingEntry,
  WheelMemoryRecord,
} from '../../shared/types';
import { api } from '../api';

interface EndgameModalProps {
  winReason: string | null;
  standings: StandingEntry[];
  awards: EndgameAward[];
  diaries?: WheelMemoryRecord[];
  onGenerateDiaries?: () => Promise<void>;
  onClose: () => void;
  onBackToLobby: () => void;
}

export function EndgameModal({
  winReason,
  standings,
  awards,
  diaries = [],
  onGenerateDiaries,
  onClose,
  onBackToLobby,
}: EndgameModalProps) {
  const [generating, setGenerating] = useState(false);

  const handleGenerate = async () => {
    if (!onGenerateDiaries) return;
    setGenerating(true);
    try {
      await onGenerateDiaries();
    } finally {
      setGenerating(false);
    }
  };
  return (
    <div className="modal-backdrop">
      <div className="modal-box">
        <div style={{ textAlign: 'center', marginBottom: 16 }}>
          <Trophy size={36} color="#fbbf24" />
          <h2 style={{ margin: '8px 0 4px', fontSize: 22 }}>星月转盘 · 终局颁奖台</h2>
          <p style={{ margin: 0, color: 'var(--moon-gold)', fontSize: 14 }}>
            {winReason}
          </p>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 18 }}>
          {standings.map((s) => (
            <div
              key={s.playerId}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '10px 14px',
                borderRadius: 10,
                background:
                  s.rank === 1
                    ? 'rgba(246, 196, 83, 0.16)'
                    : 'rgba(24, 34, 62, 0.75)',
                border: `1px solid ${s.rank === 1 ? 'var(--moon-gold)' : 'var(--border)'}`,
              }}
            >
              <div>
                <strong>#{s.rank} {s.name}</strong>
              </div>
              <div style={{ display: 'flex', gap: 14, fontSize: 13 }}>
                <span>⭐ {s.stars}</span>
                <span>💰 {s.coins}</span>
                <span style={{ color: 'var(--star-cyan)' }}>净资产 {s.netWorth}</span>
              </div>
            </div>
          ))}
        </div>

        {awards.length > 0 && (
          <>
            <h3 style={{ margin: '0 0 10px', fontSize: 15 }}>本局趣味吐槽奖项</h3>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
                gap: 10,
                marginBottom: 18,
              }}
            >
              {awards.map((a) => (
                <div
                  key={a.id}
                  style={{
                    padding: 12,
                    borderRadius: 10,
                    background: 'rgba(15, 23, 42, 0.9)',
                    border: '1px solid var(--border)',
                  }}
                >
                  <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--moon-gold)' }}>
                    {a.emoji} {a.title} · {a.winnerName}
                  </div>
                  <div style={{ marginTop: 4, fontSize: 12, color: '#cbd5e1' }}>
                    {a.reason}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        <div style={{ marginBottom: 18 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 10,
            }}
          >
            <h3 style={{ margin: 0, fontSize: 15, display: 'flex', alignItems: 'center', gap: 6 }}>
              <BookOpen size={15} color="var(--star-cyan)" />
              伴侣活动室手记（已存入记忆库）
            </h3>
            {diaries.length === 0 && onGenerateDiaries && (
              <button
                type="button"
                className="btn btn-sm"
                disabled={generating}
                onClick={() => void handleGenerate()}
              >
                {generating ? '生成中…' : '补生成手记'}
              </button>
            )}
          </div>
          {diaries.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {diaries.map((d) => (
                <div key={`${d.companionId}_${d.gameId}`} className="diary-card">
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <div style={{ fontWeight: 700, color: 'var(--moon-gold)' }}>
                      {d.companionName} · 第 {d.placement} 名（⭐{d.stars} / 🪙{d.coins}）
                    </div>
                    <a
                      className="btn btn-sm"
                      href={api.getLorebookUrl(d.companionId)}
                      download={`star-moon-wheel-${d.companionId}-lorebook.json`}
                      style={{ textDecoration: 'none' }}
                    >
                      <Download size={12} />
                      Lorebook
                    </a>
                  </div>
                  <div style={{ fontSize: 13, lineHeight: 1.55, color: '#e2e8f0' }}>
                    {d.diaryMarkdown}
                  </div>
                  {d.highlights.length > 0 && (
                    <div className="muted" style={{ fontSize: 11.5 }}>
                      高光：{d.highlights.slice(0, 2).join('；')}
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="muted" style={{ fontSize: 12.5 }}>
              手记正在整理保存中，稍后也可在大厅「记忆手记馆」查看或导出 SillyTavern Lorebook。
            </div>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button className="btn" onClick={onClose}>
            留在桌面复盘
          </button>
          <button className="btn btn-primary" onClick={onBackToLobby}>
            <RotateCcw size={14} />
            返回大厅
          </button>
        </div>
      </div>
    </div>
  );
}
