import { RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type {
  BoardGraph,
  BoardNode,
  CausalRecord,
  CompanionAction,
  CompanionExpression,
  CompanionRuntimeConfig,
  EventDef,
  ItemDef,
  MoonPhase,
  PlacedTrap,
  PlayerPublicSummary,
  TurnAnimPayload,
  WorldTagEntry,
} from '../../shared/types';
import {
  actionFxEmoji,
  actionLabel,
  expressionLabel,
  resolveCompanionImage,
} from './companionVisuals';

export type BoardTheme = 'astral' | 'sakura' | 'aurora' | 'minimal';

export interface BoardSpotlight {
  playerId: string;
  name: string;
  color: string;
  companion?: CompanionRuntimeConfig;
  expression: CompanionExpression;
  action: CompanionAction;
  text: string;
  animKey: string;
}

interface StarMoonBoardProps {
  board: BoardGraph;
  players: PlayerPublicSummary[];
  companions?: CompanionRuntimeConfig[];
  starAltarNodeId: string | null;
  visibleTraps: PlacedTrap[];
  worldTags: WorldTagEntry[];
  lotteryPot: number;
  currentPlayerIndex: number;
  moonPhase: MoonPhase;
  latestHighlight: string;
  turnAnim: TurnAnimPayload | null;
  speedMultiplier: number;
  events?: EventDef[];
  items?: ItemDef[];
  ledger?: CausalRecord[];
  starCost?: number;
  enableMarriage?: boolean;
  boardTheme?: BoardTheme;
  spotlight?: BoardSpotlight | null;
  showStage?: boolean;
  onInspectCompanion?: (companion: CompanionRuntimeConfig) => void;
  onStepHop?: (stepIndex: number) => void;
}

const TILE_ICON: Record<BoardNode['tileType'], string> = {
  start: '🏁',
  coin_bonus: '💰',
  coin_loss: '💸',
  property: '🏠',
  event: '✨',
  shop: '🏪',
  item_gain: '🎁',
  matchmaker: '💍',
  portal: '🌀',
  junction: '🔀',
  tax: '⚖️',
};

const TILE_TYPE_LABEL: Record<BoardNode['tileType'], string> = {
  start: '起点（星门广场）',
  coin_bonus: '星币福地',
  coin_loss: '迷雾扣费格',
  property: '可购置星城地产',
  event: '星月奇遇事件格',
  shop: '星月道具商店',
  item_gain: '神秘道具宝箱',
  matchmaker: '月老红线姻缘格',
  portal: '星界传送门',
  junction: '双轨分岔枢纽',
  tax: '星月税赋格',
};

const MOON_LABEL: Record<MoonPhase, string> = {
  new_moon: '🌑 新月蓄势',
  waxing: '🌓 上弦月升',
  full_moon_tide: '🌕 满月潮汐（收益 ×1.5）',
};

function outerLabelOffset(
  pos: { x: number; y: number },
  radius: number,
): { lx: number; ly: number; anchor: 'start' | 'middle' | 'end' } {
  const dx = pos.x - 500;
  const dy = pos.y - 500;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;

  const dist = radius + 16;
  const lx = Math.round(ux * dist);
  const ly = Math.round(uy * dist);
  const anchor: 'start' | 'middle' | 'end' =
    ux > 0.42 ? 'start' : ux < -0.42 ? 'end' : 'middle';
  return { lx, ly, anchor };
}

export function StarMoonBoard({
  board,
  players,
  companions = [],
  starAltarNodeId,
  visibleTraps,
  worldTags,
  lotteryPot,
  currentPlayerIndex,
  moonPhase,
  latestHighlight,
  turnAnim,
  speedMultiplier,
  events = [],
  items = [],
  ledger = [],
  starCost = 20,
  enableMarriage = true,
  boardTheme = 'astral',
  spotlight = null,
  showStage = true,
  onInspectCompanion,
  onStepHop,
}: StarMoonBoardProps) {
  const [stageFullPortrait, setStageFullPortrait] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState<{ x: number; y: number } | null>(
    null,
  );
  const dragMotionRef = useRef<{ startX: number; startY: number; moved: boolean }>({
    startX: 0,
    startY: 0,
    moved: false,
  });
  const [animStepIdx, setAnimStepIdx] = useState<number>(0);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedWorldTag, setSelectedWorldTag] =
    useState<WorldTagEntry | null>(null);

  const onStepHopRef = useRef(onStepHop);
  onStepHopRef.current = onStepHop;

  useEffect(() => {
    if (!turnAnim || turnAnim.pathNodeIds.length <= 1) {
      setAnimStepIdx(0);
      return;
    }
    setAnimStepIdx(0);
    let idx = 0;
    const stepMs = Math.max(120, Math.round(360 / speedMultiplier));
    const timer = window.setInterval(() => {
      idx += 1;
      onStepHopRef.current?.(idx);
      if (idx >= turnAnim.pathNodeIds.length - 1) {
        setAnimStepIdx(turnAnim.pathNodeIds.length - 1);
        window.clearInterval(timer);
      } else {
        setAnimStepIdx(idx);
      }
    }, stepMs);
    return () => window.clearInterval(timer);
  }, [turnAnim, speedMultiplier]);

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedNodeId(null);
        setSelectedWorldTag(null);
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, []);

  const activePlayer = players[currentPlayerIndex];

  const getPlayerRenderPos = (p: PlayerPublicSummary, idx: number) => {
    let nodeId = p.nodeId;
    if (
      turnAnim &&
      turnAnim.actorId === p.id &&
      turnAnim.pathNodeIds.length > 0 &&
      animStepIdx < turnAnim.pathNodeIds.length
    ) {
      nodeId = turnAnim.pathNodeIds[animStepIdx];
    }
    const node = board.nodes[nodeId] ?? board.nodes[board.startNodeId];
    const angle = (idx / Math.max(1, players.length)) * Math.PI * 2;
    const offset = 18;
    return {
      x: node.position.x + Math.cos(angle) * offset,
      y: node.position.y + Math.sin(angle) * offset,
    };
  };

  const portalPairsDrawn = new Set<string>();
  const tokenTransitionSec = Math.max(0.12, Number((0.28 / speedMultiplier).toFixed(2)));
  const selectedNode = selectedNodeId ? board.nodes[selectedNodeId] ?? null : null;

  const activeWorldTagSet = new Set(worldTags.map((w) => w.tag));
  const selectedNodeEvents = (() => {
    if (!selectedNode) return [];
    const pool = events.filter((e) =>
      enableMarriage ? true : !e.effects.some((op) => op.type === 'marry_nearest'),
    );
    const prioritized = pool.filter(
      (e) =>
        (e.requiresWorldTag && activeWorldTagSet.has(e.requiresWorldTag)) ||
        (moonPhase === 'full_moon_tide' && e.scope === 'moon_tide'),
    );
    const others = pool.filter((e) => !prioritized.includes(e));
    return [...prioritized, ...others].slice(0, 8);
  })();

  const selectedNodeLedger = selectedNode
    ? ledger
        .filter(
          (rec) =>
            rec.tags.includes(selectedNode.id) ||
            rec.summary.includes(selectedNode.name),
        )
        .slice(-4)
        .reverse()
    : [];

  return (
    <div
      className={`board-wrapper board-theme-${boardTheme}${moonPhase === 'full_moon_tide' ? ' moon-tide-active' : ''}`}
      onMouseDown={(e) => {
        if (e.button !== 0) return;
        dragMotionRef.current = {
          startX: e.clientX,
          startY: e.clientY,
          moved: false,
        };
        setDragging({ x: e.clientX - pan.x, y: e.clientY - pan.y });
      }}
      onMouseMove={(e) => {
        if (!dragging) return;
        if (
          Math.hypot(
            e.clientX - dragMotionRef.current.startX,
            e.clientY - dragMotionRef.current.startY,
          ) >= 6
        ) {
          dragMotionRef.current.moved = true;
        }
        setPan({ x: e.clientX - dragging.x, y: e.clientY - dragging.y });
      }}
      onMouseUp={() => setDragging(null)}
      onMouseLeave={() => setDragging(null)}
      onClick={() => {
        if (dragMotionRef.current.moved) return;
        setSelectedNodeId(null);
        setSelectedWorldTag(null);
      }}
      style={{ cursor: dragging ? 'grabbing' : 'grab' }}
    >
      {/* Active World Event Chains & Lottery Pot */}
      {(worldTags.length > 0 || lotteryPot > 0) && (
        <div className="world-tags-bar">
          {worldTags.map((w) => (
            <button
              type="button"
              key={w.tag}
              className="badge world-tag-clickable"
              onClick={(e) => {
                e.stopPropagation();
                setSelectedNodeId(null);
                setSelectedWorldTag((prev) =>
                  prev?.tag === w.tag ? null : w,
                );
              }}
              title="点击查看世界联动详情"
              style={{
                background: 'rgba(139, 92, 246, 0.25)',
                borderColor: 'rgba(167, 139, 250, 0.5)',
                color: '#ede9fe',
              }}
            >
              🔗 {w.label}
            </button>
          ))}
          {lotteryPot > 0 && (
            <span className="badge badge-gold">
              🎟️ 奖池 {lotteryPot}💰
            </span>
          )}
        </div>
      )}

      <div className="board-zoom-controls">
        <button
          type="button"
          className="btn btn-sm"
          onClick={(e) => {
            e.stopPropagation();
            setZoom((z) => Math.min(2, Number((z + 0.2).toFixed(2))));
          }}
          title="放大"
        >
          <ZoomIn size={13} />
        </button>
        <button
          type="button"
          className="btn btn-sm"
          onClick={(e) => {
            e.stopPropagation();
            setZoom((z) => Math.max(0.75, Number((z - 0.2).toFixed(2))));
          }}
          title="缩小"
        >
          <ZoomOut size={13} />
        </button>
        <button
          type="button"
          className="btn btn-sm"
          onClick={(e) => {
            e.stopPropagation();
            setZoom(1);
            setPan({ x: 0, y: 0 });
          }}
          title="重置视野"
        >
          <RotateCcw size={13} />
        </button>
      </div>

      <svg
        viewBox="-95 -45 1190 1090"
        style={{
          width: '100%',
          height: '100%',
          maxHeight: '100%',
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          transition: dragging ? 'none' : 'transform 0.15s ease',
        }}
      >
        <defs>
          <radialGradient id="nebulaCenter" cx="50%" cy="50%" r="55%">
            <stop
              offset="0%"
              stopColor={
                boardTheme === 'sakura'
                  ? 'rgba(244,114,182,0.22)'
                  : boardTheme === 'aurora'
                    ? 'rgba(52,211,153,0.22)'
                    : 'rgba(139,92,246,0.2)'
              }
            />
            <stop
              offset="55%"
              stopColor={
                boardTheme === 'sakura'
                  ? 'rgba(251,191,36,0.08)'
                  : 'rgba(56,189,248,0.1)'
              }
            />
            <stop offset="100%" stopColor="rgba(9,13,26,0)" />
          </radialGradient>
          <marker
            id="arrow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="5"
            markerHeight="5"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="rgba(244,114,182,0.85)" />
          </marker>
          {players.map((p) => (
            <clipPath key={`clip_${p.id}`} id={`token-clip-${p.id}`}>
              <circle r="13" cx="0" cy="0" />
            </clipPath>
          ))}
        </defs>

        {/* Celestial Star-Moon Astrolabe Backdrop */}
        {boardTheme !== 'minimal' && (
          <g pointerEvents="none" opacity={moonPhase === 'full_moon_tide' ? 0.95 : 0.78}>
            <circle cx="500" cy="500" r="475" fill="url(#nebulaCenter)" />
            <circle
              cx="500"
              cy="500"
              r="435"
              fill="none"
              stroke="rgba(148, 163, 184, 0.14)"
              strokeWidth="1.5"
              strokeDasharray="4 10"
            />
            <circle
              cx="500"
              cy="500"
              r="300"
              fill="none"
              stroke={
                moonPhase === 'full_moon_tide'
                  ? 'rgba(251, 191, 36, 0.28)'
                  : 'rgba(56, 189, 248, 0.14)'
              }
              strokeWidth="2"
              strokeDasharray="12 8"
            />
            <circle
              cx="500"
              cy="500"
              r="195"
              fill="none"
              stroke="rgba(246, 196, 83, 0.16)"
              strokeWidth="1.5"
            />
            {/* Astrolabe compass ticks */}
            {Array.from({ length: 12 }, (_, idx) => {
              const rad = (idx * Math.PI) / 6;
              const x1 = 500 + Math.cos(rad) * 290;
              const y1 = 500 + Math.sin(rad) * 290;
              const x2 = 500 + Math.cos(rad) * 312;
              const y2 = 500 + Math.sin(rad) * 312;
              return (
                <line
                  key={`tick_${idx}`}
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke="rgba(246, 196, 83, 0.25)"
                  strokeWidth={idx % 3 === 0 ? '2.5' : '1.2'}
                />
              );
            })}
            {/* Layout-specific celestial emblem */}
            {board.layoutShape === 'figure8' ? (
              <g opacity={0.35}>
                <circle
                  cx="350"
                  cy="500"
                  r="175"
                  fill="none"
                  stroke="rgba(244, 114, 182, 0.36)"
                  strokeWidth="2"
                  strokeDasharray="8 6"
                />
                <circle
                  cx="650"
                  cy="500"
                  r="175"
                  fill="none"
                  stroke="rgba(56, 189, 248, 0.36)"
                  strokeWidth="2"
                  strokeDasharray="8 6"
                />
              </g>
            ) : (
              <path
                d="M 522 336 A 145 145 0 1 0 656 544 A 118 118 0 1 1 522 336 Z"
                fill="rgba(246, 196, 83, 0.08)"
                stroke="rgba(246, 196, 83, 0.2)"
                strokeWidth="1.5"
              />
            )}
            {/* Decorative constellation lines & twinkling starfield */}
            <polyline
              points="-20,120 85,75 180,145 255,95"
              fill="none"
              stroke="rgba(56, 189, 248, 0.22)"
              strokeWidth="1.5"
              strokeDasharray="4 4"
            />
            <polyline
              points="760,840 865,785 950,860 1030,810"
              fill="none"
              stroke="rgba(244, 114, 182, 0.22)"
              strokeWidth="1.5"
              strokeDasharray="4 4"
            />
            {[
              [-20, 120, 3.2, '0s'],
              [85, 75, 2.5, '0.7s'],
              [180, 145, 3, '1.4s'],
              [255, 95, 2.4, '2.1s'],
              [880, 90, 3.4, '0.4s'],
              [960, 190, 2.6, '1.2s'],
              [40, 820, 3, '0.9s'],
              [140, 900, 2.5, '1.9s'],
              [760, 840, 2.6, '0.3s'],
              [865, 785, 3.2, '1.5s'],
              [950, 860, 2.8, '2.2s'],
              [1030, 810, 2.4, '0.8s'],
              [310, 210, 2.2, '1.7s'],
              [700, 225, 2.5, '0.5s'],
              [305, 770, 2.4, '1.1s'],
              [715, 765, 2.8, '2.4s'],
            ].map(([sx, sy, sr, delay], i) => (
              <circle
                key={`star_${i}`}
                cx={Number(sx)}
                cy={Number(sy)}
                r={Number(sr)}
                fill={i % 3 === 0 ? '#fde68a' : i % 3 === 1 ? '#bae6fd' : '#fbcfe8'}
                className="twinkle-star"
                style={{ animationDelay: String(delay) }}
              />
            ))}
          </g>
        )}

        {/* Directed track edges (shortcuts drawn as curved arcs avoiding center stage) */}
        {board.nodeOrder.map((id) => {
          const n = board.nodes[id];
          return n.nextIds.map((nid, bIdx) => {
            const target = board.nodes[nid];
            if (!target) return null;
            const isBranch = n.nextIds.length > 1 && bIdx > 0;
            if (isBranch) {
              const mx = (n.position.x + target.position.x) / 2;
              const my = (n.position.y + target.position.y) / 2;
              const vx = mx - 500;
              const vy = my - 500;
              const vlen = Math.hypot(vx, vy) || 1;
              const ctrlX = Math.round(mx + (vx / vlen) * 140);
              const ctrlY = Math.round(my + (vy / vlen) * 140);
              return (
                <path
                  key={`${id}_${nid}`}
                  d={`M ${n.position.x} ${n.position.y} Q ${ctrlX} ${ctrlY} ${target.position.x} ${target.position.y}`}
                  fill="none"
                  stroke="rgba(244, 114, 182, 0.72)"
                  strokeWidth={5}
                  strokeDasharray="10 6"
                  markerEnd="url(#arrow)"
                />
              );
            }
            return (
              <line
                key={`${id}_${nid}`}
                x1={n.position.x}
                y1={n.position.y}
                x2={target.position.x}
                y2={target.position.y}
                stroke="rgba(148, 163, 184, 0.35)"
                strokeWidth={4}
              />
            );
          });
        })}

        {/* Portal connection dashed arcs */}
        {board.nodeOrder.map((id) => {
          const n = board.nodes[id];
          if (n.tileType !== 'portal' || !n.portalTargetId) return null;
          const key = [id, n.portalTargetId].sort().join('__');
          if (portalPairsDrawn.has(key)) return null;
          portalPairsDrawn.add(key);
          const target = board.nodes[n.portalTargetId];
          if (!target) return null;
          return (
            <path
              key={key}
              d={`M ${n.position.x} ${n.position.y} Q 500 220 ${target.position.x} ${target.position.y}`}
              fill="none"
              stroke="rgba(167, 139, 250, 0.35)"
              strokeWidth="3"
              strokeDasharray="6 8"
            />
          );
        })}

        {/* Board Nodes with non-overlapping outer labels */}
        {board.nodeOrder.map((id) => {
          const node = board.nodes[id];
          const isAltar = starAltarNodeId === id;
          const owner = node.ownerId
            ? players.find((p) => p.id === node.ownerId)
            : null;
          const zoneColor = node.zone ? board.zones[node.zone]?.color : undefined;
          const trap = visibleTraps.find((t) => t.nodeId === id);

          const nodeRadius =
            board.nodeOrder.length >= 32
              ? 22
              : board.nodeOrder.length >= 24
                ? 25
                : 29;

          const baseFill =
            node.tileType === 'start'
              ? '#451a03'
              : node.tileType === 'matchmaker'
                ? '#4c1d3d'
                : node.tileType === 'shop'
                  ? '#1e3a5f'
                  : node.tileType === 'portal'
                    ? '#2e1065'
                    : '#111936';

          const strokeColor = isAltar
            ? '#fbbf24'
            : owner
              ? owner.color
              : zoneColor ?? 'rgba(148,163,184,0.45)';

          const { lx, ly, anchor } = outerLabelOffset(node.position, nodeRadius);
          const shortName =
            node.name.length > 6 ? `${node.name.slice(0, 6)}…` : node.name;
          const subText =
            node.tileType === 'property' && node.price
              ? owner
                ? `${'★'.repeat(node.level)} · 租${node.baseRent}`
                : `💰${node.price}`
              : null;

          const isSelected = selectedNodeId === id;
          return (
            <g
              key={id}
              className="board-node-group"
              transform={`translate(${node.position.x}, ${node.position.y})`}
              onClick={(e) => {
                if (dragMotionRef.current.moved) return;
                e.stopPropagation();
                setSelectedWorldTag(null);
                setSelectedNodeId((prev) => (prev === id ? null : id));
              }}
            >
              <title>{`${node.name}（点击查看详情）`}</title>
              {isSelected && (
                <circle
                  r={nodeRadius + 13}
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth="3.5"
                  strokeDasharray="6 4"
                />
              )}
              {isAltar && (
                <circle
                  r={nodeRadius + 9}
                  fill="none"
                  stroke="#fbbf24"
                  strokeWidth="4"
                  className="altar-ring"
                />
              )}
              <circle
                r={nodeRadius}
                className="board-node-circle"
                fill={baseFill}
                stroke={isSelected ? '#38bdf8' : strokeColor}
                strokeWidth={owner || isAltar || isSelected ? 4.5 : 2.5}
              />
              {owner && (
                <circle
                  r={nodeRadius - 5}
                  fill={owner.color}
                  opacity={0.22}
                />
              )}
              <text
                y={0}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={nodeRadius >= 26 ? 16 : 13}
              >
                {isAltar ? '⭐' : TILE_ICON[node.tileType]}
              </text>
              <text
                x={lx}
                y={ly}
                textAnchor={anchor}
                dominantBaseline="central"
                fill="#e2e8f0"
                fontSize={board.nodeOrder.length >= 32 ? 12 : 13}
                fontWeight="600"
              >
                {shortName}
              </text>
              {subText && (
                <text
                  x={lx}
                  y={ly + 14}
                  textAnchor={anchor}
                  dominantBaseline="central"
                  fill={owner ? owner.color : '#94a3b8'}
                  fontSize="11"
                >
                  {subText}
                </text>
              )}
              {trap && (
                <text
                  x={nodeRadius - 3}
                  y={-nodeRadius + 3}
                  textAnchor="middle"
                  fontSize="14"
                >
                  {trap.trapType === 'roadblock' ? '🚧' : '💣'}
                </text>
              )}
            </g>
          );
        })}

        {/* Player Tokens (circular companion avatars when available) */}
        {players.map((p, idx) => {
          const pos = getPlayerRenderPos(p, idx);
          const isTurn = idx === currentPlayerIndex;
          const comp = companions.find(
            (c) => c.id === p.companionId || c.name === p.name,
          );
          const tokenAvatar = !p.isHuman
            ? comp?.avatarUrl || resolveCompanionImage(comp, 'smile')
            : undefined;

          return (
            <g
              key={p.id}
              transform={`translate(${pos.x}, ${pos.y})`}
              style={{
                transition: `transform ${tokenTransitionSec}s cubic-bezier(0.22, 1, 0.36, 1)`,
              }}
            >
              {isTurn && (
                <circle
                  r={18.5}
                  fill="none"
                  stroke="#fbbf24"
                  strokeWidth="3"
                  opacity={0.9}
                />
              )}
              <circle
                r={14.5}
                fill={p.color}
                stroke="#090d1a"
                strokeWidth="3"
              />
              {tokenAvatar ? (
                <image
                  href={tokenAvatar}
                  x={-13}
                  y={-13}
                  width={26}
                  height={26}
                  preserveAspectRatio="xMidYMin slice"
                  clipPath={`url(#token-clip-${p.id})`}
                />
              ) : (
                <text
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize="11"
                  fontWeight="800"
                  fill="#090d1a"
                >
                  {p.name.slice(0, 1)}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {/* Center Stage (non-blocking inside open orbit center) */}
      <div className="board-center-stage">
        <div
          style={{
            fontSize: 11.5,
            color: 'var(--moon-gold)',
            fontWeight: 700,
          }}
        >
          {MOON_LABEL[moonPhase]}
        </div>
        <div style={{ marginTop: 4, fontSize: 13, fontWeight: 700 }}>
          {activePlayer ? `当前行动：${activePlayer.name}` : '对局进行中'}
        </div>
        {turnAnim && (
          <div
            style={{
              marginTop: 6,
              padding: '4px 8px',
              borderRadius: 8,
              background: 'rgba(56, 189, 248, 0.14)',
              fontSize: 12,
              color: '#bae6fd',
            }}
          >
            🎲 {turnAnim.actorName} 掷出 {turnAnim.diceRolls.join(' + ')} ={' '}
            <strong>{turnAnim.rollTotal}</strong> 点
          </div>
        )}
        <div
          style={{
            marginTop: 6,
            fontSize: 11.5,
            color: '#cbd5e1',
            lineHeight: 1.4,
          }}
        >
          {latestHighlight}
        </div>
        <div
          style={{
            marginTop: 4,
            fontSize: 10.5,
            color: 'var(--text-muted)',
          }}
        >
          💡 点击任意棋盘格或左上角联动标签可查看详情
        </div>
      </div>

      {/* Animated Companion Spotlight Stage Card (bottom-right, non-blocking) */}
      {showStage && spotlight && spotlight.companion && (() => {
        const imgUrl = resolveCompanionImage(
          spotlight.companion,
          spotlight.expression,
          stageFullPortrait,
        );
        if (!imgUrl) return null;
        return (
          <div
            className="companion-stage-card"
            style={{ borderColor: spotlight.color }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="companion-stage-portrait"
              style={{ borderColor: spotlight.color }}
              onClick={() => {
                if (onInspectCompanion && spotlight.companion) {
                  onInspectCompanion(spotlight.companion);
                } else {
                  setStageFullPortrait((v) => !v);
                }
              }}
              title="点击切换全身立绘 / 查看详情"
            >
              <img
                key={spotlight.animKey}
                src={imgUrl}
                alt={spotlight.name}
                className={`char-anim-${spotlight.action}`}
                style={{
                  objectFit: stageFullPortrait ? 'contain' : 'cover',
                }}
              />
              <span className="fx-badge">{actionFxEmoji(spotlight.action)}</span>
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 4,
                }}
              >
                <strong style={{ fontSize: 13.5, color: spotlight.color }}>
                  {spotlight.companion.avatarEmoji} {spotlight.name}
                </strong>
                {spotlight.companion.portraitUrl && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ fontSize: 10, padding: '1px 6px' }}
                    onClick={() => setStageFullPortrait((v) => !v)}
                  >
                    {stageFullPortrait ? '特写' : '全身'}
                  </button>
                )}
              </div>
              <div style={{ marginTop: 3, display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                <span className="badge" style={{ fontSize: 10, padding: '1px 5px' }}>
                  {expressionLabel(spotlight.expression)}
                </span>
                {spotlight.action !== 'idle' && (
                  <span className="badge badge-gold" style={{ fontSize: 10, padding: '1px 5px' }}>
                    {actionLabel(spotlight.action)}
                  </span>
                )}
              </div>
              <div
                style={{
                  marginTop: 5,
                  fontSize: 12,
                  color: '#f1f5f9',
                  lineHeight: 1.4,
                }}
              >
                {spotlight.text}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Non-blocking Tile / World-Chain Inspector Card */}
      {selectedNode && (
        <div
          className="tile-inspector"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div className="row" style={{ gap: 6 }}>
              <span style={{ fontSize: 18 }}>
                {starAltarNodeId === selectedNode.id
                  ? '⭐'
                  : TILE_ICON[selectedNode.tileType]}
              </span>
              <div>
                <div style={{ fontWeight: 700, fontSize: 14 }}>
                  {selectedNode.name}
                </div>
                <div className="muted" style={{ fontSize: 11 }}>
                  {TILE_TYPE_LABEL[selectedNode.tileType]}
                  {selectedNode.zone && board.zones[selectedNode.zone]
                    ? ` · ${board.zones[selectedNode.zone].name}`
                    : ''}
                </div>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setSelectedNodeId(null)}
              title="关闭详情 (ESC)"
            >
              <X size={13} />
            </button>
          </div>

          {starAltarNodeId === selectedNode.id && (
            <div className="badge badge-gold">
              ⭐ 当前星月摘星台在此处！路过/停留可花 {starCost}💰 摘取 1 颗星
            </div>
          )}

          {/* Players & traps currently here */}
          {(() => {
            const herePlayers = players.filter((p) => p.nodeId === selectedNode.id);
            const hereTrap = visibleTraps.find((t) => t.nodeId === selectedNode.id);
            if (herePlayers.length === 0 && !hereTrap) return null;
            return (
              <div className="tile-inspector-section">
                {herePlayers.length > 0 && (
                  <div>
                    当前停留玩家：
                    {herePlayers.map((p) => (
                      <span
                        key={p.id}
                        className="badge"
                        style={{ marginLeft: 4, borderColor: p.color }}
                      >
                        {p.name}
                      </span>
                    ))}
                  </div>
                )}
                {hereTrap && (
                  <div style={{ color: '#fca5a5' }}>
                    {hereTrap.trapType === 'roadblock'
                      ? '🚧 这里有临时路障，下位经过者将被强制拦停'
                      : '💣 这里埋有暗陷阱，踩中将损失星币'}
                  </div>
                )}
              </div>
            );
          })()}

          {/* Tile-specific details */}
          {selectedNode.tileType === 'property' && (
            <div className="tile-inspector-section">
              {(() => {
                const owner = selectedNode.ownerId
                  ? players.find((p) => p.id === selectedNode.ownerId)
                  : null;
                const baseRent = selectedNode.baseRent ?? 8;
                const price = selectedNode.price ?? 22;
                const currentRent = owner
                  ? Math.round(
                      baseRent *
                        selectedNode.level *
                        (moonPhase === 'full_moon_tide' ? 1.5 : 1),
                    )
                  : baseRent;
                return (
                  <>
                    <div>
                      归属：
                      {owner ? (
                        <strong style={{ color: owner.color }}>{owner.name}</strong>
                      ) : (
                        <span className="muted">无主空地（可购置）</span>
                      )}
                    </div>
                    <div>
                      购价 <strong>{price}💰</strong> · 等级{' '}
                      <strong>Lv.{selectedNode.level}/3</strong> · 当前过路费{' '}
                      <strong>{currentRent}💰</strong>
                      {moonPhase === 'full_moon_tide' && owner ? '（含满月×1.5）' : ''}
                    </div>
                    <div className="muted" style={{ fontSize: 11 }}>
                      伴侣路过可免租；满级升级费约 {Math.round(price * 0.7)}💰
                    </div>
                  </>
                );
              })()}
            </div>
          )}

          {selectedNode.tileType === 'matchmaker' && (
            <div className="tile-inspector-section">
              <div style={{ fontWeight: 600, color: '#f9a8d4' }}>
                💍 月老红线格规则
              </div>
              <div className="muted">
                停留自动与距离最近的玩家结为星月伴侣；若最近距离并列两人，直接触发「三人结婚」！伴侣间过路免租，分红同享。若其中一人已婚且与新对象结婚，则触发重婚地震（原配多得家产，移情方仅分 30%）。
              </div>
            </div>
          )}

          {selectedNode.tileType === 'portal' && selectedNode.portalTargetId && (
            <div className="tile-inspector-section">
              <div>
                🌀 传送终点：
                <strong>
                  {board.nodes[selectedNode.portalTargetId]?.name ??
                    selectedNode.portalTargetId}
                </strong>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setSelectedNodeId(selectedNode.portalTargetId!)}
              >
                查看传送目标格详情
              </button>
            </div>
          )}

          {selectedNode.tileType === 'event' && (
            <div className="tile-inspector-section">
              <div style={{ fontWeight: 600, color: '#bae6fd' }}>
                ✨ 奇遇事件池 & 当前联动
              </div>
              {worldTags.length > 0 && (
                <div style={{ color: '#ddd6fe' }}>
                  🔗 活跃联动：{worldTags.map((w) => w.label).join('、')}
                </div>
              )}
              {moonPhase === 'full_moon_tide' && (
                <div style={{ color: '#fde68a' }}>
                  🌕 当前为满月潮汐，将优先抽取高收益满月事件与双倍波动！
                </div>
              )}
              {selectedNodeEvents.length > 0 ? (
                <div className="col" style={{ gap: 5, marginTop: 2 }}>
                  {selectedNodeEvents.map((ev) => {
                    const isLinkedReady =
                      ev.requiresWorldTag &&
                      activeWorldTagSet.has(ev.requiresWorldTag);
                    return (
                      <div
                        key={ev.id}
                        style={{
                          padding: '5px 7px',
                          borderRadius: 8,
                          background: isLinkedReady
                            ? 'rgba(139, 92, 246, 0.22)'
                            : 'rgba(15, 23, 42, 0.65)',
                          border: isLinkedReady
                            ? '1px solid rgba(167, 139, 250, 0.5)'
                            : '1px solid rgba(148, 163, 184, 0.16)',
                        }}
                      >
                        <div style={{ fontWeight: 600 }}>
                          {isLinkedReady ? '🔗 [已解锁联动] ' : ''}
                          {ev.scope === 'moon_tide' ? '🌕 ' : ''}
                          {ev.title}
                        </div>
                        <div className="muted" style={{ fontSize: 11 }}>
                          {ev.description}
                        </div>
                        {ev.chainHint && (
                          <div style={{ fontSize: 11, color: '#c4b5fd' }}>
                            后续：{ev.chainHint}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="muted">
                  停留将随机抽取奇遇、姻缘、满月或世界联动事件。
                </div>
              )}
            </div>
          )}

          {(selectedNode.tileType === 'shop' ||
            selectedNode.tileType === 'item_gain') &&
            items.length > 0 && (
              <div className="tile-inspector-section">
                <div style={{ fontWeight: 600 }}>
                  {selectedNode.tileType === 'shop'
                    ? '🏪 商店在售道具预览'
                    : '🎁 宝箱可抽道具池预览'}
                </div>
                <div className="col" style={{ gap: 4 }}>
                  {items
                    .filter((i) =>
                      selectedNode.tileType === 'shop' ? i.shopCost > 0 : true,
                    )
                    .slice(0, 6)
                    .map((it) => (
                      <div key={it.id} style={{ fontSize: 11.5 }}>
                        <strong>{it.name}</strong>
                        {selectedNode.tileType === 'shop' && ` (${it.shopCost}💰)`}：
                        <span className="muted">{it.description}</span>
                      </div>
                    ))}
                </div>
              </div>
            )}

          {selectedNode.tileType !== 'event' &&
            selectedNode.tileType !== 'property' &&
            selectedNode.tileType !== 'matchmaker' &&
            selectedNode.tileType !== 'portal' &&
            selectedNode.tileType !== 'shop' &&
            selectedNode.tileType !== 'item_gain' && (
              <div className="tile-inspector-section">
                <div className="muted">
                  {selectedNode.tileType === 'start' &&
                    '每次经过或停留在起点可领取巡游星币补给。'}
                  {selectedNode.tileType === 'coin_bonus' &&
                    `停留可收获星币（当前${moonPhase === 'full_moon_tide' ? '满月潮汐享 ×1.5 倍加成' : '基础福地收益'}）。`}
                  {selectedNode.tileType === 'coin_loss' &&
                    '迷雾扣费格，踩中会损失少量星币（持有月神护盾可抵消）。'}
                  {selectedNode.tileType === 'tax' &&
                    '星月税赋格，按净资产比例纳税并充入全桌惊喜奖池。'}
                  {selectedNode.tileType === 'junction' &&
                    '双轨分岔点，路线会在此合流或分向捷径支路。'}
                </div>
              </div>
            )}

          {selectedNodeLedger.length > 0 && (
            <div className="tile-inspector-section">
              <div style={{ fontWeight: 600 }}>📜 本格近期触发记录</div>
              {selectedNodeLedger.map((rec) => (
                <div key={rec.id} style={{ fontSize: 11.5 }} className="muted">
                  [R{rec.round}] {rec.summary}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {selectedWorldTag && (
        <div
          className="tile-inspector"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div style={{ fontWeight: 700, fontSize: 14, color: '#ddd6fe' }}>
              🔗 世界联动 · {selectedWorldTag.label}
            </div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setSelectedWorldTag(null)}
            >
              <X size={13} />
            </button>
          </div>
          <div className="muted">
            标签 ID：<code>{selectedWorldTag.tag}</code> · 持续至第{' '}
            <strong>{selectedWorldTag.expiresAfterRound}</strong> 轮结束
          </div>
          <div className="tile-inspector-section">
            <div style={{ fontWeight: 600 }}>✨ 已解锁的后续联动事件</div>
            {events.filter((e) => e.requiresWorldTag === selectedWorldTag.tag)
              .length > 0 ? (
              events
                .filter((e) => e.requiresWorldTag === selectedWorldTag.tag)
                .map((ev) => (
                  <div key={ev.id} style={{ fontSize: 12 }}>
                    <strong>{ev.title}</strong>：
                    <span className="muted">{ev.description}</span>
                  </div>
                ))
            ) : (
              <div className="muted">当前正在影响全桌事件与奇遇走向。</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
