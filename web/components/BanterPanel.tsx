import { MessageCircle, ScrollText, Send } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type {
  BanterMessage,
  CausalRecord,
  CompanionRuntimeConfig,
  PlayerPublicSummary,
} from '../../shared/types';
import {
  actionLabel,
  expressionLabel,
  resolveCompanionImage,
} from './companionVisuals';

interface BanterPanelProps {
  banter: BanterMessage[];
  ledger: CausalRecord[];
  players: PlayerPublicSummary[];
  companions?: CompanionRuntimeConfig[];
  quickChats: string[];
  onSendChat: (text: string, mentionIds?: string[]) => Promise<void>;
}

const KIND_TAG: Record<BanterMessage['kind'], string> = {
  boast: '开场大话',
  reaction: '落格感想',
  interjection: '桌边插嘴',
  human_chat: '你',
  human_reply: '回应你',
  system_highlight: '星月司仪',
};

export function BanterPanel({
  banter,
  ledger,
  players,
  companions = [],
  quickChats,
  onSendChat,
}: BanterPanelProps) {
  const [tab, setTab] = useState<'chat' | 'ledger'>('chat');
  const [text, setText] = useState('');
  const [mentionId, setMentionId] = useState<string>('');
  const feedRef = useRef<HTMLDivElement | null>(null);

  const aiPlayers = players.filter((p) => !p.isHuman);

  useEffect(() => {
    if (feedRef.current) {
      feedRef.current.scrollTop = feedRef.current.scrollHeight;
    }
  }, [banter.length, ledger.length, tab]);

  const handleSend = async (customText?: string) => {
    const body = (customText ?? text).trim();
    if (!body) return;
    if (!customText) setText('');
    const mentioned = mentionId ? [mentionId] : undefined;
    const prefix =
      mentionId && !customText
        ? `@${aiPlayers.find((p) => p.id === mentionId)?.name ?? ''} `
        : '';
    await onSendChat(`${prefix}${body}`.trim(), mentioned);
  };

  return (
    <div
      className="card"
      style={{
        flex: 1,
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {/* Tabs */}
      <div
        style={{
          display: 'flex',
          borderBottom: '1px solid var(--border)',
          padding: '8px 10px',
          gap: 8,
        }}
      >
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => setTab('chat')}
          style={{
            flex: 1,
            borderColor: tab === 'chat' ? 'var(--star-cyan)' : 'var(--border)',
            background:
              tab === 'chat' ? 'rgba(56, 189, 248, 0.16)' : undefined,
          }}
        >
          <MessageCircle size={13} />
          桌边闲聊 ({banter.length})
        </button>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => setTab('ledger')}
          style={{
            flex: 1,
            borderColor: tab === 'ledger' ? 'var(--moon-gold)' : 'var(--border)',
            background:
              tab === 'ledger' ? 'rgba(246, 196, 83, 0.16)' : undefined,
          }}
        >
          <ScrollText size={13} />
          战报账本 ({ledger.length})
        </button>
      </div>

      {/* Feed */}
      <div ref={feedRef} className="banter-feed">
        {tab === 'chat'
          ? banter.map((m) => {
              const comp = companions.find(
                (c) =>
                  c.id === m.playerId ||
                  c.name === m.playerName ||
                  players.find((p) => p.id === m.playerId)?.companionId === c.id,
              );
              const thumb = !m.isHuman
                ? resolveCompanionImage(comp, m.expression)
                : undefined;
              const exprTag = m.expression ? expressionLabel(m.expression) : '';
              const actTag =
                m.action && m.action !== 'idle' ? actionLabel(m.action) : '';
              return (
                <div
                  key={m.id}
                  className="banter-item"
                  style={{
                    borderLeftColor: m.color,
                    background: m.isHuman
                      ? 'rgba(245, 158, 11, 0.14)'
                      : 'rgba(24, 34, 62, 0.75)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: 3,
                      fontSize: 11.5,
                      gap: 6,
                    }}
                  >
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                      }}
                    >
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={m.playerName}
                          style={{
                            width: 20,
                            height: 20,
                            borderRadius: '50%',
                            objectFit: 'cover',
                            objectPosition: '50% 18%',
                            border: `1px solid ${m.color}`,
                          }}
                        />
                      ) : (
                        <span>{m.avatarEmoji ?? '💬'}</span>
                      )}
                      <strong style={{ color: m.color }}>{m.playerName}</strong>
                      {(exprTag || actTag) && (
                        <span
                          className="badge"
                          style={{ fontSize: 10, padding: '1px 5px' }}
                        >
                          {[exprTag, actTag].filter(Boolean).join('·')}
                        </span>
                      )}
                    </span>
                    <span style={{ color: 'var(--text-muted)' }}>
                      第{m.round}轮 · {KIND_TAG[m.kind]}
                    </span>
                  </div>
                  <div style={{ color: '#f1f5f9', lineHeight: 1.45 }}>{m.text}</div>
                </div>
              );
            })
          : ledger.map((rec) => (
              <div
                key={rec.id}
                className="banter-item"
                style={{
                  borderLeftColor:
                    rec.dramaScore >= 75 ? 'var(--love-rose)' : 'var(--moon-gold)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: 11,
                    color: 'var(--text-muted)',
                    marginBottom: 2,
                  }}
                >
                  <span>第 {rec.round} 轮 · {rec.category}</span>
                  {rec.dramaScore >= 75 && (
                    <span style={{ color: '#fda4af' }}>🔥 高能时刻</span>
                  )}
                </div>
                <div style={{ fontSize: 12.5 }}>{rec.summary}</div>
              </div>
            ))}
      </div>

      {/* Always-available Non-Blocking Interjection Bar */}
      <div className="interject-bar">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setMentionId('')}
            style={{
              padding: '2px 7px',
              fontSize: 11,
              borderColor: !mentionId ? 'var(--star-cyan)' : 'var(--border)',
            }}
          >
            @全桌
          </button>
          {aiPlayers.map((ai) => (
            <button
              key={ai.id}
              type="button"
              className="btn btn-sm"
              onClick={() => setMentionId(ai.id === mentionId ? '' : ai.id)}
              style={{
                padding: '2px 7px',
                fontSize: 11,
                borderColor: mentionId === ai.id ? ai.color : 'var(--border)',
                color: mentionId === ai.id ? ai.color : undefined,
              }}
            >
              @{ai.name}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
          {quickChats.map((q) => (
            <button
              key={q}
              type="button"
              className="btn btn-sm"
              onClick={() => void handleSend(q)}
              style={{ padding: '3px 7px', fontSize: 11.5 }}
            >
              {q}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSend();
          }}
          style={{ display: 'flex', gap: 6 }}
        >
          <input
            className="input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="随时插嘴吐槽/接梗（不暂停棋盘）…"
            maxLength={140}
          />
          <button className="btn btn-primary btn-sm" type="submit">
            <Send size={13} />
          </button>
        </form>
      </div>
    </div>
  );
}
