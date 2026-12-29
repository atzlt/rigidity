import { Point } from "pixi.js";

/** The four cardinal grid directions. */
export type Direction = "up" | "down" | "left" | "right";

/** All directions in the fixed order `up`, `down`, `left`, `right`. */
export const DIRECTIONS: readonly Direction[] = ["up", "down", "left", "right"];

const VECTORS: Record<Direction, readonly [number, number]> = {
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0],
};

/** Shared cell-space unit vectors for each direction (`up` is `(0, -1)`). Use `toVec` when a fresh point is needed. */
export const DIRECTION_VECTOR: Readonly<Record<Direction, Point>> = {
  up: new Point(0, -1),
  down: new Point(0, 1),
  left: new Point(-1, 0),
  right: new Point(1, 0),
};

/** Returns a fresh unit `Point` pointing in `direction`. */
export function toVec(direction: Direction): Point {
  const [x, y] = VECTORS[direction];
  return new Point(x, y);
}

/** Returns a new `Point` with `x = a.x + b.x` and `y = a.y + b.y`. */
export function add(a: Point, b: Point): Point {
  return new Point(a.x + b.x, a.y + b.y);
}

/** Returns a new `Point` one cell from `pos` in `direction`. */
export function stepPos(pos: Point, direction: Direction): Point {
  return add(pos, DIRECTION_VECTOR[direction]);
}

/** True when both coordinates match. */
export function samePos(a: Point, b: Point): boolean {
  return a.x === b.x && a.y === b.y;
}

/** Read-only two-dimensional array indexed as `grid[y][x]`; rows may be ragged. */
export type Grid<T> = ReadonlyArray<ReadonlyArray<T>>;

/** Number of rows in a grid (`grid.length`). */
export function gridHeight(grid: Grid<unknown>): number {
  return grid.length;
}

/** Length of the widest row in a grid, or 0 for an empty grid. */
export function gridWidth(grid: Grid<unknown>): number {
  let width = 0;
  for (const row of grid) width = Math.max(width, row.length);
  return width;
}

/** Returns `grid[y][x]`, or `undefined` when the row or column is outside the grid. */
export function cellAt<T>(grid: Grid<T>, x: number, y: number): T | undefined {
  return grid[y]?.[x];
}

/** True when `x` and `y` are integers naming an existing row and column; out-of-range coordinates return false. */
export function inBounds(grid: Grid<unknown>, x: number, y: number): boolean {
  return (
    Number.isInteger(x) &&
    Number.isInteger(y) &&
    y >= 0 &&
    y < grid.length &&
    x >= 0 &&
    x < (grid[y]?.length ?? 0)
  );
}

/** True when `pos` is an integer cell inside the map and `map[y][x] === true`. Missing or non-integer cells are not walkable. */
export function isWalkable(map: Grid<boolean>, pos: Point): boolean {
  if (!Number.isInteger(pos.x) || !Number.isInteger(pos.y)) return false;
  if (pos.y < 0 || pos.y >= map.length) return false;
  const row = map[pos.y];
  return pos.x >= 0 && pos.x < row.length && row[pos.x] === true;
}

/** Returns a fresh `Point` for each true cell of `mask`, in row-major order. */
export function maskToPoints(mask: Grid<boolean>): Point[] {
  const points: Point[] = [];
  for (let y = 0; y < mask.length; y++) {
    const row = mask[y];
    for (let x = 0; x < row.length; x++) {
      if (row[x]) points.push(new Point(x, y));
    }
  }
  return points;
}

/** Search configuration for `bfs`. */
export interface BFSOptions<Node, Key> {
  /** Nodes to seed the queue; each start is visited and included in `found` regardless of `filter`. */
  starts: readonly Node[];
  /** Returns neighbours to consider from `node`; unreachable nodes are filtered before insertion. */
  neighbours: (node: Node) => Iterable<Node>;
  /** Maps a node to a key used for deduplication, maps, and path lookup. */
  keyOf: (node: Node) => Key;
  /** Optional acceptance predicate applied to neighbours; rejected neighbours are neither visited nor included in `found`. */
  filter?: (node: Node) => boolean;
  /** Optional predicate checked on each dequeued node; returning true stops further expansion. */
  earlyExit?: (node: Node) => boolean;
}

/** Result of a breadth-first traversal, including shortest-path reconstruction. */
export interface BFSResult<Node, Key> {
  /** Every node seen during traversal, keyed by `keyOf`; starts are included even if `filter` rejects them. */
  found: Map<Key, Node>;
  /** Unique nodes reached and queued, keyed by `keyOf`, including the starts. */
  visited: Map<Key, Node>;
  /** Shortest path from any start to `target`, reconstructed from first discovery, or `null` when `target` was not visited. */
  path: (target: Key) => Node[] | null;
}

/**
 * Generic breadth-first search from one or more starts. Starts are always
 * visited even if `filter` would reject them; neighbours must pass `filter`
 * before being visited. `earlyExit` stops expansion when it returns true for a
 * dequeued node. Returns all seen nodes and a `path(target)` reconstructor.
 *
 * @example
 * import { Point } from "pixi.js";
 * import { bfs, isWalkable } from "rigidity/core";
 *
 * const result = bfs<Point, string>({
 *   starts: [player.pos],
 *   neighbours: (p) => [
 *     new Point(p.x + 1, p.y),
 *     new Point(p.x - 1, p.y),
 *     new Point(p.x, p.y + 1),
 *     new Point(p.x, p.y - 1),
 *   ],
 *   keyOf: (p) => `${p.x},${p.y}`,
 *   filter: (p) => isWalkable(state.map, p),
 * });
 * const reachable = result.found.get("3,1"); // Point or undefined
 * const shortest = result.path("4,1"); // Point[] | null
 */
export function bfs<Node, Key>(options: BFSOptions<Node, Key>): BFSResult<Node, Key> {
  const { starts, neighbours, keyOf, filter, earlyExit } = options;
  const visited = new Map<Key, Node>();
  const found = new Map<Key, Node>();
  const parent = new Map<Key, Key>();
  const queue: Node[] = [];

  for (const start of starts) {
    const key = keyOf(start);
    found.set(key, start);
    if (!visited.has(key)) {
      visited.set(key, start);
      queue.push(start);
    }
  }

  for (let head = 0; head < queue.length; head++) {
    const node = queue[head];
    const key = keyOf(node);

    if (earlyExit?.(node)) break;

    for (const neighbour of neighbours(node)) {
      if (filter && !filter(neighbour)) continue;
      const neighbourKey = keyOf(neighbour);
      found.set(neighbourKey, neighbour);
      if (visited.has(neighbourKey)) continue;
      visited.set(neighbourKey, neighbour);
      parent.set(neighbourKey, key);
      queue.push(neighbour);
    }
  }

  return {
    found,
    visited,
    path: (target) => {
      if (!visited.has(target)) return null;
      const result: Node[] = [];
      let current: Key | undefined = target;
      while (current !== undefined) {
        result.unshift(visited.get(current)!);
        current = parent.get(current);
      }
      return result;
    },
  };
}
