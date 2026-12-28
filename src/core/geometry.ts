import { Point } from "pixi.js";

/** Cardinal direction used by grid movement helpers. */
export type Direction = "up" | "down" | "left" | "right";

/** All four directions in reading order. */
export const DIRECTIONS: readonly Direction[] = ["up", "down", "left", "right"];

const VECTORS: Record<Direction, readonly [number, number]> = {
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0],
};

/** Cell-space unit vectors for the four grid directions. */
export const DIRECTION_VECTOR: Readonly<Record<Direction, Point>> = {
  up: new Point(0, -1),
  down: new Point(0, 1),
  left: new Point(-1, 0),
  right: new Point(1, 0),
};

/** Type guard for a direction string. */
export function isDirection(value: string): value is Direction {
  return value === "up" || value === "down" || value === "left" || value === "right";
}

/** Returns a fresh vector for a direction. */
export function toVec(direction: Direction): Point {
  const [x, y] = VECTORS[direction];
  return new Point(x, y);
}

/** Returns a new point equal to `a + b`. */
export function add(a: Point, b: Point): Point {
  return new Point(a.x + b.x, a.y + b.y);
}

/** Returns the cell one step from `pos` in a direction. */
export function stepPos(pos: Point, direction: Direction): Point {
  return add(pos, DIRECTION_VECTOR[direction]);
}

/** Compares two cell positions by coordinates. */
export function samePos(a: Point, b: Point): boolean {
  return a.x === b.x && a.y === b.y;
}

/** A rectangular or ragged grid indexed as `grid[y][x]`. */
export type Grid<T> = ReadonlyArray<ReadonlyArray<T>>;

/** Number of rows in a grid. */
export function gridHeight(grid: Grid<unknown>): number {
  return grid.length;
}

/** Length of the widest row in a grid (0 for an empty grid). */
export function gridWidth(grid: Grid<unknown>): number {
  let width = 0;
  for (const row of grid) width = Math.max(width, row.length);
  return width;
}

/** Reads a cell safely, returning `undefined` outside the grid. */
export function cellAt<T>(grid: Grid<T>, x: number, y: number): T | undefined {
  return grid[y]?.[x];
}

/** True when (x, y) lies inside the grid's bounding extent. */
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

/** Reads a boolean map safely; missing cells are not walkable. */
export function isWalkable(map: Grid<boolean>, pos: Point): boolean {
  if (!Number.isInteger(pos.x) || !Number.isInteger(pos.y)) return false;
  if (pos.y < 0 || pos.y >= map.length) return false;
  const row = map[pos.y];
  return pos.x >= 0 && pos.x < row.length && row[pos.x] === true;
}

/** Converts a boolean mask into the list of its true cells. */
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
  starts: readonly Node[];
  neighbours: (node: Node) => Iterable<Node>;
  keyOf: (node: Node) => Key;
  filter?: (node: Node) => boolean;
  earlyExit?: (node: Node) => boolean;
}

/** Result of a breadth-first traversal, including shortest-path reconstruction. */
export interface BFSResult<Node, Key> {
  /** Every node accepted by the traversal, keyed by `keyOf`. */
  found: Map<Key, Node>;
  /** Nodes reached and queued, keyed by `keyOf`. */
  visited: Map<Key, Node>;
  /** Shortest path from any start to `target`, or null when unreached. */
  path: (target: Key) => Node[] | null;
}

/**
 * Generic breadth-first search from one or more starts.
 * @param options Start nodes, neighbour iteration, a key function, and optional filters.
 * @returns Reached nodes and a `path(target)` reconstructor.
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
