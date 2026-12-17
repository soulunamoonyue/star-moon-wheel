import { ArrowLeft, Gauge, Palette, Sparkles, Trophy, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useState } from 'react';
import type {
  BanterMessage,
  EventPopupPayload,
  PreRollAction,
  RoomSnapshotResponse,
  TurnAnimPayload,
  TurnDecision,
} from '../../shared/types';
import { api, connectRoomSocket, type CatalogResponse } from '../api';
import { soundEngine } from '../audio/sound-engine';
import { BanterPanel } from '../components/BanterPanel';
import {
  moodFallbackAction,
  moodFallbackExpression,
} from '../components/companionVisuals';
import { DramaPopup } from '../components/DramaPopup';
import { EndgameModal } from '../components/EndgameModal';
import { HumanActionDock } from '../components/HumanActionDock';
import { SeatCards, type PlayerVisualState } from '../components/SeatCards';
import {
  type BoardSpotlight,
  type BoardTheme,
  StarMoonBoard,
} from '../components/StarMoonBoard';

interface GameTableProps {
  initialRoom: RoomSnapshotResponse;
  catalog: CatalogResponse;
  onBackToLobby: () => void;
}

export function GameTable({
  initialRoom,
  catalog,
  onBackToLobby,
}: GameTableProps) {
  const [room, setRoom] = useState<RoomSnapshotResponse>(initialRoom);
  const [submitting, setSubmitting] = useState(false);
  const [turnAnim, setTurnAnim] = useState<TurnAnimPayload | null>(null);
  const [activePopup, setActivePopup] = useState<EventPopupPayload | null>(null);
  const [speedMultiplier, setSpeedMultiplier] = useState<number>(1.0);
  const [muted, setMuted] = useState<boolean>(() => soundEngine.isMuted());
  const [boardTheme, setBoardTheme] = useState<BoardTheme>(() => {
    try {
      const saved = window.localStorage.getItem('smw-board-theme');
      if (
        saved === 'astral' ||
        saved === 'sakura' ||
        saved === 'aurora' ||
        saved === 'minimal'
      ) {
        return saved;
      }
    } catch {
      /* ignore */
    }
    return 'astral';
  });
  const [showStage, setShowStage] = useState<boolean>(true);
  const [playerVisuals, setPlayerVisuals] = useState<
    Record<string, PlayerVisualState>
  >({});
  const [spotlight, setSpotlight] = useState<BoardSpotlight | null>(null);
  const [activeBubbles, setActiveBubbles] = useState<
    Record<string, BanterMessage>
  >({});
  const [showEndgame, setShowEndgame] = useState(
    initialRoom.view.status === 'finished',
  );

  useEffect(() => {
    setRoom(initialRoom);
    setShowEndgame(initialRoom.view.status === 'finished');
    setActivePopup(null);
    setSpotlight(null);
  }, [initialRoom.meta.gameId]);

  const updateTheme = (next: BoardTheme) => {
    setBoardTheme(next);
    try {
      window.localStorage.setItem('smw-board-theme', next);
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    const disconnect = connectRoomSocket(room.meta.gameId, (ev) => {
      if (ev.type === 'snapshot') {
        setRoom((prev) => {
          if (
            prev.view.status !== 'finished' &&
            ev.data.view.status === 'finished'
          ) {
            soundEngine.playVictory();
          }
          return ev.data;
        });
        if (ev.data.view.status === 'finished') {
          setShowEndgame(true);
        }
      } else if (ev.type === 'banter') {
        const msg = ev.data;
        if (!msg.isHuman && msg.playerId !== 'system') {
          soundEngine.playBubble();
        }
        setRoom((prev) => {
          if (prev.banter.some((b) => b.id === msg.id)) return prev;
          return { ...prev, banter: [...prev.banter, msg] };
        });
        if (msg.playerId !== 'system') {
          if (!msg.isHuman) {
            const expr = msg.expression ?? moodFallbackExpression(msg.mood);
            const act = msg.action ?? moodFallbackAction(msg.mood);
            const matchedComp = room.companions.find(
              (c) => c.id === msg.playerId || c.name === msg.playerName,
            );
            setPlayerVisuals((prev) => ({
              ...prev,
              [msg.playerId]: {
                expression: expr,
                action: act,
                animKey: msg.id,
              },
            }));
            setSpotlight({
              playerId: msg.playerId,
              name: msg.playerName,
              color: msg.color,
              companion: matchedComp,
              expression: expr,
              action: act,
              text: msg.text,
              animKey: msg.id,
            });
          }
          setActiveBubbles((prev) => ({ ...prev, [msg.playerId]: msg }));
          window.setTimeout(() => {
            setActiveBubbles((prev) => {
              if (prev[msg.playerId]?.id !== msg.id) return prev;
              const copy = { ...prev };
              delete copy[msg.playerId];
              return copy;
            });
          }, 7000);
        }
      } else if (ev.type === 'turn_anim') {
        setTurnAnim(ev.data);
        soundEngine.playDiceRoll();
      } else if (ev.type === 'popup') {
        setActivePopup(ev.data);
        if (ev.data.kind === 'marriage' || ev.data.kind === 'remarry') {
          soundEngine.playMarriage();
        } else if (ev.data.tone === 'gold') {
          soundEngine.playStarGain();
        } else {
          soundEngine.playDramaAlert();
        }
      } else if (ev.type === 'ai_status') {
        setRoom((prev) => ({ ...prev, aiBusyPlayerId: ev.data.playerId }));
      }
    });

    return () => disconnect();
  }, [room.meta.gameId]);

  const human =
    room.view.players.find((p) => p.isHuman) ?? room.view.players[0];

  const latestHighlight =
    [...room.view.recentLedger]
      .reverse()
      .find((r) => r.dramaScore >= 45)?.summary ??
    room.view.recentLedger[room.view.recentLedger.length - 1]?.summary ??
    '准备掷骰，开启星月转盘！';

  const handlePreAction = async (action: PreRollAction) => {
    setSubmitting(true);
    try {
      const res = await api.submitPreAction(room.meta.gameId, action);
      setRoom(res.room);
      if (res.popup) {
        setActivePopup(res.popup);
      }
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitTurn = async (decision: TurnDecision) => {
    setSubmitting(true);
    try {
      const res = await api.submitAction(room.meta.gameId, decision);
      setRoom(res.room);
      if (res.room.view.status === 'finished') {
        setShowEndgame(true);
      }
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendChat = async (text: string, mentionIds?: string[]) => {
    try {
      await api.sendChat(room.meta.gameId, text, mentionIds);
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div>
      <header className="topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-sm" onClick={onBackToLobby}>
            <ArrowLeft size={14} />
            大厅
          </button>
          <strong style={{ fontSize: 16 }}>🌙 {room.meta.title}</strong>
          <span className="badge badge-gold">
            第 {room.view.round} / {room.view.config.maxRounds} 轮
          </span>
          <span className="badge">
            {room.view.config.mode === 'star_rush'
              ? `⭐ 摘星竞速 (${room.view.config.targetStars}星胜)`
              : `🏰 星城大亨 (${room.view.config.targetNetWorth}净资产胜)`}
          </span>
          <span className="badge">
            {room.view.board.name} · {room.view.board.nodeOrder.length}格
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              fontSize: 12,
              color: 'var(--text-muted)',
            }}
          >
            <Gauge size={13} />
            <select
              className="select"
              style={{ width: 'auto', padding: '3px 8px', fontSize: 12 }}
              value={String(speedMultiplier)}
              onChange={(e) => setSpeedMultiplier(Number(e.target.value))}
            >
              <option value="0.7">🐢 悠闲 0.7x</option>
              <option value="1">🌙 舒适 1.0x</option>
              <option value="1.6">⚡ 轻快 1.6x</option>
            </select>
          </label>
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              fontSize: 12,
              color: 'var(--text-muted)',
            }}
            title="切换棋盘星图背景风格"
          >
            <Palette size={13} />
            <select
              className="select"
              style={{ width: 'auto', padding: '3px 8px', fontSize: 12 }}
              value={boardTheme}
              onChange={(e) => updateTheme(e.target.value as BoardTheme)}
            >
              <option value="astral">🌌 星月星图</option>
              <option value="sakura">🌸 樱月庭院</option>
              <option value="aurora">✨ 极光秘境</option>
              <option value="minimal">🌑 极简深空</option>
            </select>
          </label>
          <button
            type="button"
            className={`btn btn-sm ${showStage ? 'btn-primary' : ''}`}
            onClick={() => setShowStage((v) => !v)}
            title="开关棋盘右下角伴侣立绘演出"
          >
            <Sparkles size={13} />
            {showStage ? '立绘开' : '立绘关'}
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setMuted(soundEngine.toggleMute())}
            title={muted ? '开启音效' : '静音'}
          >
            {muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
            {muted ? '静音' : '音效'}
          </button>
          {room.view.config.enableMarriage && (
            <span className="badge badge-rose">💍 婚约礼金开启</span>
          )}
          {room.view.status === 'finished' && (
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => setShowEndgame(true)}
            >
              <Trophy size={13} />
              查看颁奖台
            </button>
          )}
        </div>
      </header>

      <DramaPopup popup={activePopup} onDismiss={() => setActivePopup(null)} />

      <div className="table-layout">
        <aside className="left-col">
          <SeatCards
            players={room.view.players}
            companions={room.companions}
            config={room.view.config}
            currentPlayerIndex={room.view.currentPlayerIndex}
            aiBusyPlayerId={room.aiBusyPlayerId}
            activeBubbles={activeBubbles}
            playerVisuals={playerVisuals}
          />
        </aside>

        <main className="center-col">
          <StarMoonBoard
            board={room.view.board}
            players={room.view.players}
            companions={room.companions}
            starAltarNodeId={room.view.starAltarNodeId}
            visibleTraps={room.view.visibleTraps}
            worldTags={room.view.worldTags}
            lotteryPot={room.view.lotteryPot}
            currentPlayerIndex={room.view.currentPlayerIndex}
            moonPhase={room.view.moonPhase}
            latestHighlight={latestHighlight}
            turnAnim={turnAnim}
            speedMultiplier={speedMultiplier}
            events={catalog.events}
            items={catalog.items}
            ledger={room.view.recentLedger}
            starCost={room.view.config.starCost}
            enableMarriage={room.view.config.enableMarriage}
            boardTheme={boardTheme}
            spotlight={spotlight}
            showStage={showStage}
            onStepHop={(idx) => soundEngine.playStepHop(idx)}
          />
          <HumanActionDock
            view={room.view}
            human={human}
            itemCatalog={catalog.items}
            quickBoasts={room.quickBoasts}
            busy={submitting || room.aiBusyPlayerId !== null}
            onPreAction={handlePreAction}
            onSubmitTurn={handleSubmitTurn}
          />
        </main>

        <aside className="right-col">
          <BanterPanel
            banter={room.banter}
            ledger={room.view.recentLedger}
            players={room.view.players}
            companions={room.companions}
            quickChats={room.quickChats}
            onSendChat={handleSendChat}
          />
        </aside>
      </div>

      {showEndgame && room.view.status === 'finished' && (
        <EndgameModal
          winReason={room.view.winReason}
          standings={room.view.standings}
          awards={room.awards}
          diaries={room.diaries}
          onGenerateDiaries={async () => {
            const res = await api.generateGameMemories(room.meta.gameId);
            setRoom((prev) => ({ ...prev, diaries: res.diaries }));
          }}
          onClose={() => setShowEndgame(false)}
          onBackToLobby={onBackToLobby}
        />
      )}
    </div>
  );
}
