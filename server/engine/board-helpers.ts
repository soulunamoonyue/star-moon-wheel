import type { GameState } from '../../shared/types';
import { pickOne, type RngCursor } from './rng';

export function computePositionFallbackRandomNode(
  state: GameState,
  excludeNodeId: string,
  rng: RngCursor,
): string {
  const candidates = state.board.nodeOrder.filter((id) => id !== excludeNodeId);
  if (candidates.length === 0) return excludeNodeId;
  return pickOne(rng, candidates);
}

export function pickNextStarAltarNode(
  state: GameState,
  excludeNodeId: string | null,
  rng: RngCursor,
): string {
  const candidates = state.board.nodeOrder.filter((id) => {
    const node = state.board.nodes[id];
    return (
      id !== state.board.startNodeId &&
      id !== excludeNodeId &&
      node.tileType !== 'portal'
    );
  });
  if (candidates.length === 0) return state.board.startNodeId;
  return pickOne(rng, candidates);
}
