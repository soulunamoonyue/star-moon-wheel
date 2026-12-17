import { BookOpen, Play, Plus, Settings, Trash2, Wrench } from 'lucide-react';
import { useState } from 'react';
import type { RoomMeta } from '../../shared/types';

interface LobbyProps {
  games: RoomMeta[];
  onNewGame: () => void;
  onOpenProviders: () => void;
  onOpenMemories: () => void;
  onOpenStudio: () => void;
  onOpenGame: (gameId: string) => void;
  onDeleteGame: (gameId: string) => Promise<void>;
}

export function Lobby({
  games,
  onNewGame,
  onOpenProviders,
  onOpenMemories,
  onOpenStudio,
  onOpenGame,
  onDeleteGame,
}: LobbyProps) {
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const handleDelete = async (gameId: string) => {
    setDeletingId(gameId);
    try {
      await onDeleteGame(gameId);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="page-shell">
      <div
        className="card"
        style={{
          padding: '28px 26px',
          marginBottom: 22,
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 16,
          background:
            'linear-gradient(135deg, rgba(24, 34, 66, 0.94) 0%, rgba(15, 23, 42, 0.94) 100%)',
          borderColor: 'rgba(246, 196, 83, 0.35)',
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 28 }}>🌙</span>
            <h1 style={{ margin: 0, fontSize: 26, letterSpacing: 0.5 }}>
              星月转盘{' '}
              <span style={{ fontSize: 14, color: 'var(--moon-gold)' }}>
                Souluna Rec Room
              </span>
            </h1>
          </div>
          <p style={{ margin: '8px 0 0', color: 'var(--text-muted)', fontSize: 14 }}>
            15–20 分钟轻奇幻派对大富翁 · 摘星竞速 / 星城大亨 · 星月婚约礼金与离婚分家 · 联动事件与随时插嘴
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button type="button" className="btn" onClick={onOpenMemories}>
            <BookOpen size={16} />
            记忆手记馆
          </button>
          <button type="button" className="btn" onClick={onOpenStudio}>
            <Wrench size={16} />
            星月工坊
          </button>
          <button type="button" className="btn" onClick={onOpenProviders}>
            <Settings size={16} />
            模型与 API 设置
          </button>
          <button type="button" className="btn btn-primary" onClick={onNewGame}>
            <Plus size={16} />
            开启新对局
          </button>
        </div>
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 12,
        }}
      >
        <h2 style={{ margin: 0, fontSize: 17 }}>历史与进行中的对局</h2>
        <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
          共 {games.length} 桌存档
        </span>
      </div>

      {games.length === 0 ? (
        <div
          className="card"
          style={{
            padding: 40,
            textAlign: 'center',
            color: 'var(--text-muted)',
          }}
        >
          还没有星月桌游记录，点击右上角「开启新对局」拉上 AI 伴侣开一把 15 分钟派对吧！
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))',
            gap: 14,
          }}
        >
          {games.map((g) => (
            <div
              key={g.gameId}
              className="card"
              style={{
                padding: 16,
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <strong style={{ fontSize: 16 }}>{g.title}</strong>
                <span className={`badge ${g.status === 'finished' ? 'badge-gold' : ''}`}>
                  {g.status === 'finished'
                    ? '已结算'
                    : `第 ${g.round}/${g.maxRounds} 轮`}
                </span>
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                {g.mode === 'star_rush' ? '⭐ 摘星竞速' : '🏰 星城大亨'} · {g.mapName} ({g.nodeCount} 格)
              </div>
              <div style={{ fontSize: 12.5, color: '#cbd5e1' }}>
                牌桌成员：{g.playerNames.join(' · ')}
              </div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  marginTop: 4,
                }}
              >
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  disabled={deletingId === g.gameId}
                  onClick={() => void handleDelete(g.gameId)}
                >
                  <Trash2 size={13} />
                  {deletingId === g.gameId ? '删除中…' : '删除'}
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => onOpenGame(g.gameId)}
                >
                  <Play size={13} />
                  {g.status === 'finished' ? '查看战报' : '继续对局'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
