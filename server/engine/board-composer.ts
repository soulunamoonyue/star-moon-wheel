import type {
  AnchorNodeDef,
  BoardGraph,
  BoardNode,
  ElasticSegmentDef,
  GameState,
  MapTemplate,
  ZoneDef,
} from '../../shared/types';
import { nextInt, pickOne, type RngCursor, weightedPick } from './rng';

function allocateSegmentCounts(
  segments: ElasticSegmentDef[],
  totalFill: number,
): number[] {
  const minTotal = segments.reduce((acc, s) => acc + s.minFill, 0);
  if (totalFill < minTotal) {
    throw new Error(
      `Requested fill count (${totalFill}) is smaller than minimum segment fills (${minTotal})`,
    );
  }

  const counts = segments.map((s) => s.minFill);
  let remaining = totalFill - minTotal;
  const totalWeight = segments.reduce((acc, s) => acc + s.weight, 0);

  // Proportional base allocation
  const remainders: { idx: number; frac: number }[] = [];
  let assigned = 0;
  for (let i = 0; i < segments.length; i++) {
    const exact = (remaining * segments[i].weight) / totalWeight;
    const whole = Math.floor(exact);
    counts[i] += whole;
    assigned += whole;
    remainders.push({ idx: i, frac: exact - whole });
  }

  remaining -= assigned;
  remainders.sort((a, b) => b.frac - a.frac);
  for (let k = 0; k < remaining; k++) {
    counts[remainders[k % remainders.length].idx] += 1;
  }

  return counts;
}

function computePosition(
  shape: 'ring' | 'figure8',
  index: number,
  total: number,
): { x: number; y: number } {
  const angle = (index / total) * Math.PI * 2 - Math.PI / 2;
  const cx = 500;
  const cy = 500;
  if (shape === 'figure8') {
    // Non-self-intersecting twin-bay peanut orbit leaving center (500, 500) wide open
    const rx = 425;
    const ry = 345 + 85 * Math.cos(2 * angle);
    return {
      x: Math.round(cx + rx * Math.cos(angle)),
      y: Math.round(cy + ry * Math.sin(angle)),
    };
  }

  // Classic circular/orbital ring with top start
  const r = 390;
  return {
    x: Math.round(cx + r * Math.cos(angle)),
    y: Math.round(cy + r * Math.sin(angle)),
  };
}

export function composeBoard(
  template: MapTemplate,
  requestedNodeCount: number,
  rng: RngCursor,
): BoardGraph {
  if (
    requestedNodeCount < template.minNodes ||
    requestedNodeCount > template.maxNodes
  ) {
    throw new Error(
      `nodeCount ${requestedNodeCount} out of bounds [${template.minNodes}, ${template.maxNodes}] for ${template.id}`,
    );
  }

  const totalFill = requestedNodeCount - template.anchors.length;
  const fillCounts = allocateSegmentCounts(template.segments, totalFill);

  const anchorMap = new Map<string, AnchorNodeDef>();
  for (const anchor of template.anchors) {
    anchorMap.set(anchor.id, anchor);
  }

  const zoneMap: Record<string, ZoneDef> = {};
  for (const z of template.zones) {
    zoneMap[z.id] = z;
  }

  const orderedDefs: {
    id: string;
    name: string;
    tileType: BoardNode['tileType'];
    zone?: string;
    price?: number;
    baseRent?: number;
    baseAmount?: number;
    portalPairKey?: string;
    tags: string[];
  }[] = [];

  const usedNames = new Map<string, number>();
  const uniquifyName = (rawName: string): string => {
    const count = (usedNames.get(rawName) ?? 0) + 1;
    usedNames.set(rawName, count);
    return count === 1 ? rawName : `${rawName}·${count}`;
  };

  for (let sIdx = 0; sIdx < template.segments.length; sIdx++) {
    const seg = template.segments[sIdx];
    const fromAnchor = anchorMap.get(seg.fromAnchorId);
    if (!fromAnchor) {
      throw new Error(`Unknown segment anchor: ${seg.fromAnchorId}`);
    }

    orderedDefs.push({
      id: fromAnchor.id,
      name: fromAnchor.name,
      tileType: fromAnchor.tileType,
      zone: fromAnchor.zone,
      price: fromAnchor.price,
      baseRent: fromAnchor.baseRent,
      baseAmount: fromAnchor.baseAmount,
      portalPairKey: fromAnchor.portalPairKey,
      tags: [...(fromAnchor.tags ?? [])],
    });

    const fillCount = fillCounts[sIdx];
    for (let f = 0; f < fillCount; f++) {
      const entry = weightedPick(rng, seg.pool);
      const pickedName = uniquifyName(pickOne(rng, entry.namePool));
      const zone =
        entry.zoneIds && entry.zoneIds.length > 0
          ? pickOne(rng, entry.zoneIds)
          : undefined;

      let price: number | undefined;
      let baseRent: number | undefined;
      if (entry.tileType === 'property') {
        const [minP, maxP] = entry.priceRange ?? [100, 160];
        price = Math.round(nextInt(rng, minP, maxP) / 5) * 5;
        const ratio = entry.rentRatio ?? 0.36;
        baseRent = Math.max(20, Math.round((price * ratio) / 5) * 5);
      }

      orderedDefs.push({
        id: `${seg.id}_fill_${f + 1}`,
        name: pickedName,
        tileType: entry.tileType,
        zone,
        price,
        baseRent,
        baseAmount: entry.baseAmount,
        tags: [],
      });
    }
  }

  const nodes: Record<string, BoardNode> = {};
  const nodeOrder: string[] = [];
  const total = orderedDefs.length;

  for (let i = 0; i < total; i++) {
    const def = orderedDefs[i];
    const nextDef = orderedDefs[(i + 1) % total];
    nodes[def.id] = {
      id: def.id,
      index: i,
      name: def.name,
      tileType: def.tileType,
      nextIds: [nextDef.id],
      position: computePosition(template.layoutShape, i, total),
      zone: def.zone,
      price: def.price,
      baseRent: def.baseRent,
      baseAmount: def.baseAmount,
      ownerId: null,
      level: 0,
      tags: def.tags,
    };
    nodeOrder.push(def.id);
  }

  // Pair portals
  const portalGroups = new Map<string, string[]>();
  for (const def of orderedDefs) {
    if (def.tileType === 'portal' && def.portalPairKey) {
      const arr = portalGroups.get(def.portalPairKey) ?? [];
      arr.push(def.id);
      portalGroups.set(def.portalPairKey, arr);
    }
  }
  for (const ids of portalGroups.values()) {
    if (ids.length >= 2) {
      for (let i = 0; i < ids.length; i++) {
        const targetId = ids[(i + 1) % ids.length];
        nodes[ids[i]].portalTargetId = targetId;
      }
    }
  }

  // Wire branching junctions (for figure8 / multi-route maps)
  for (const branch of template.junctionBranches ?? []) {
    const fromNode = nodes[branch.fromAnchorId];
    const toNode = nodes[branch.branchToAnchorId];
    if (fromNode && toNode && !fromNode.nextIds.includes(toNode.id)) {
      fromNode.nextIds.push(toNode.id);
    }
  }

  const startNode =
    orderedDefs.find((d) => d.tileType === 'start') ?? orderedDefs[0];

  const board: BoardGraph = {
    templateId: template.id,
    name: template.name,
    layoutShape: template.layoutShape,
    startNodeId: startNode.id,
    zones: zoneMap,
    nodes,
    nodeOrder,
  };

  validateBoardConnectivity(board);
  return board;
}

export function validateBoardConnectivity(board: BoardGraph): void {
  const visited = new Set<string>();
  const queue: string[] = [board.startNodeId];
  visited.add(board.startNodeId);

  while (queue.length > 0) {
    const currId = queue.shift()!;
    const curr = board.nodes[currId];
    if (!curr || curr.nextIds.length === 0) {
      throw new Error(`Dead-end node detected in board: ${currId}`);
    }
    for (const nextId of curr.nextIds) {
      if (!board.nodes[nextId]) {
        throw new Error(`Broken edge ${currId} -> ${nextId}`);
      }
      if (!visited.has(nextId)) {
        visited.add(nextId);
        queue.push(nextId);
      }
    }
  }

  if (visited.size !== board.nodeOrder.length) {
    throw new Error(
      `Board has unreachable nodes: visited ${visited.size}/${board.nodeOrder.length}`,
    );
  }
}

export function shortestPathDistance(
  board: BoardGraph,
  fromId: string,
  toId: string,
): number {
  if (fromId === toId) return 0;
  const dist = new Map<string, number>([[fromId, 0]]);
  const queue: string[] = [fromId];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    const d = dist.get(curr)!;
    const node = board.nodes[curr];
    if (!node) continue;
    for (const nextId of node.nextIds) {
      if (!dist.has(nextId)) {
        if (nextId === toId) return d + 1;
        dist.set(nextId, d + 1);
        queue.push(nextId);
      }
    }
  }
  return Infinity;
}

export function computeNextBranchToward(
  board: BoardGraph,
  junctionId: string,
  targetId: string,
): string {
  const node = board.nodes[junctionId];
  if (!node || node.nextIds.length === 0) {
    throw new Error(`Invalid junction node: ${junctionId}`);
  }
  if (node.nextIds.length === 1) return node.nextIds[0];

  let bestNext = node.nextIds[0];
  let bestDist = Infinity;
  for (const candidate of node.nextIds) {
    const d =
      candidate === targetId
        ? 0
        : shortestPathDistance(board, candidate, targetId);
    if (d < bestDist) {
      bestDist = d;
      bestNext = candidate;
    }
  }
  return bestNext;
}

export function undirectedNodeDistance(
  board: BoardGraph,
  aId: string,
  bId: string,
): number {
  return Math.min(
    shortestPathDistance(board, aId, bId),
    shortestPathDistance(board, bId, aId),
  );
}

/**
 * Finds the nearest other player(s) on the board.
 * If multiple players tie at the minimum distance (within 0 steps difference),
 * returns up to `maxCount` (default 2) so 3-person marriage can trigger!
 */
export function findNearestOtherPlayerIds(
  state: GameState,
  actorId: string,
  maxCount = 2,
): string[] {
  const actor = state.players.find((p) => p.id === actorId);
  if (!actor) return [];

  const scored = state.players
    .filter((p) => p.id !== actorId)
    .map((p) => ({
      id: p.id,
      dist: undirectedNodeDistance(state.board, actor.nodeId, p.nodeId),
    }))
    .sort((a, b) => a.dist - b.dist);

  if (scored.length === 0) return [];
  const minDist = scored[0].dist;
  const tied = scored.filter((s) => s.dist === minDist).map((s) => s.id);
  return tied.slice(0, maxCount);
}
