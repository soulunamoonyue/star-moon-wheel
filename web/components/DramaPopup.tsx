import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { EventPopupPayload } from '../../shared/types';

interface DramaPopupProps {
  popup: EventPopupPayload | null;
  onDismiss: () => void;
}

const TONE_COLORS: Record<EventPopupPayload['tone'], string> = {
  gold: 'rgba(246, 196, 83, 0.7)',
  rose: 'rgba(244, 114, 182, 0.75)',
  cyan: 'rgba(56, 189, 248, 0.7)',
  danger: 'rgba(251, 113, 133, 0.8)',
  purple: 'rgba(167, 139, 250, 0.75)',
};

export function DramaPopup({ popup, onDismiss }: DramaPopupProps) {
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    if (!popup || hovered) return;
    const timer = window.setTimeout(onDismiss, 4400);
    return () => window.clearTimeout(timer);
  }, [popup, hovered, onDismiss]);

  if (!popup) return null;

  return (
    <div
      className="drama-popup"
      style={{ borderColor: TONE_COLORS[popup.tone] }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div className="drama-popup-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 22 }}>{popup.emoji}</span>
          <div>
            <div style={{ fontWeight: 800, fontSize: 15 }}>{popup.title}</div>
            {popup.subtitle && (
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                {popup.subtitle}
              </div>
            )}
          </div>
        </div>
        <button
          type="button"
          className="btn btn-sm"
          onClick={onDismiss}
          style={{ padding: '3px 6px' }}
          title="关闭"
        >
          <X size={13} />
        </button>
      </div>

      <div
        style={{
          fontSize: 13,
          color: '#e2e8f0',
          lineHeight: 1.5,
          whiteSpace: 'pre-line',
        }}
      >
        {popup.description}
      </div>

      {popup.coinDeltas.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {popup.coinDeltas.map((d, i) => (
            <span
              key={`${d.playerName}_${i}`}
              className="badge"
              style={{
                borderColor:
                  d.delta >= 0
                    ? 'rgba(52, 211, 153, 0.45)'
                    : 'rgba(251, 113, 133, 0.45)',
                color: d.delta >= 0 ? '#6ee7b7' : '#fda4af',
              }}
            >
              {d.playerName} {d.delta >= 0 ? `+${d.delta}` : d.delta}💰
            </span>
          ))}
        </div>
      )}

      {popup.chainHint && (
        <div
          style={{
            fontSize: 11.5,
            color: '#ddd6fe',
            background: 'rgba(139, 92, 246, 0.16)',
            padding: '5px 8px',
            borderRadius: 8,
            border: '1px solid rgba(167, 139, 250, 0.35)',
          }}
        >
          🔗 {popup.chainHint}
        </div>
      )}
    </div>
  );
}
