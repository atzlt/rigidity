import { Point } from "pixi.js";

/**
 * One of the four cardinal moves on a grid: up, down, left, or right.
 * Directions are strings, so they can be used directly as game actions or
 * keyboard-binding values. Use `toVec` to convert one to a fresh Pixi `Point`
 * when calculating coordinates.
 */
export type Direction = "up" | "down" | "left" | "right";

/**
 * All cardinal directions in a stable traversal order: up, down, left, right.
 * Use this list when generating neighbours so search and rule behavior are
 * deterministic.
 */
export const DIRECTIONS: readonly Direction[] = ["up", "down", "left", "right"];

const VECTORS: Record<Direction, readonly [number, number]> = {
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0],
};

/**
 * Shared cell-space unit vectors for each direction. `up` is `(0, -1)` and
 * `right` is `(1, 0)`.
 *
 * These `Point` instances are shared constants; do not mutate them. Use
 * `toVec` when code needs a fresh, safely mutable point.
 */
export const DIRECTION_VECTOR: Readonly<Record<Direction, Point>> = {
  up: new Point(0, -1),
  down: new Point(0, 1),
  left: new Point(-1, 0),
  right: new Point(1, 0),
};

/**
 * Returns a fresh unit `Point` pointing in `direction`.
 *
 * Unlike `DIRECTION_VECTOR`, the returned point is not shared and can be
 * mutated safely.
 */
export function toVec(direction: Direction): Point {
  const [x, y] = VECTORS[direction];
  return new Point(x, y);
}

/**
 * Adds two points component by component and returns a fresh `Point`.
 * Neither input is changed.
 */
export function add(a: Point, b: Point): Point {
  return new Point(a.x + b.x, a.y + b.y);
}

/**
 * Returns the neighboring cell one unit from `pos` in `direction`.
 * The input point is not changed.
 */
export function stepPos(pos: Point, direction: Direction): Point {
  return add(pos, DIRECTION_VECTOR[direction]);
}

/** Compares two points by their coordinates, not by object identity. */
export function samePos(a: Point, b: Point): boolean {
  return a.x === b.x && a.y === b.y;
}

/**
 * Read-only two-dimensional data indexed as `grid[y][x]`.
 *
 * Rows may have different lengths. Helpers such as `inBounds` and `cellAt`
 * respect each row's own width rather than assuming a rectangular grid.
 */
export type Grid<T> = ReadonlyArray<ReadonlyArray<T>>;

/** Returns the number of rows in `grid`, including empty rows. */
export function gridHeight(grid: Grid<unknown>): number {
  return grid.length;
}

/**
 * Returns the length of the widest row.
 * Empty grids and grids of empty rows return `0`.
 */
export function gridWidth(grid: Grid<unknown>): number {
  let width = 0;
  for (const row of grid) width = Math.max(width, row.length);
  return width;
}

/**
 * Reads one cell without throwing for a missing row or column.
 *
 * Since grids may be ragged, a column can be in range for one row and outside
 * another. An out-of-range coordinate returns `undefined`, just like a cell
 * whose stored value itself is `undefined`.
 */
export function cellAt<T>(grid: Grid<T>, x: number, y: number): T | undefined {
  return grid[y]?.[x];
}

/**
 * Checks whether integer coordinates name an existing cell.
 *
 * This tests the selected row's actual length, so it works with ragged grids.
 * Non-integer and out-of-range coordinates return `false`.
 */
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

/**
 * Tests whether `pos` names a walkable map cell.
 *
 * Both coordinates must be integers, the row and column must exist, and the
 * cell must be exactly `true`. Missing cells, false cells, and non-integer
 * coordinates are not walkable.
 */
export function isWalkable(map: Grid<boolean>, pos: Point): boolean {
  if (!Number.isInteger(pos.x) || !Number.isInteger(pos.y)) return false;
  if (pos.y < 0 || pos.y >= map.length) return false;
  const row = map[pos.y];
  return pos.x >= 0 && pos.x < row.length && row[pos.x] === true;
}

/**
 * Converts a boolean grid mask into cell coordinates.
 *
 * Each `true` cell becomes a fresh Pixi `Point`. Results use row-major order:
 * left to right within each row, then top to bottom. False cells are skipped.
 */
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

/**
 * Options for searching an unweighted graph breadth-first. Breadth-first
 * search examines all nodes one step from a start before nodes two steps away.
 * See each property for how it controls the search.
 *
 * @see bfs
 * @see BFSResult
 */
export interface BFSOptions<Node, Key> {
  /**
   * Initial nodes, considered in array order. `filter` does not test starts.
   * If two starts have the same search key, BFS uses the first one; see
   * {@link BFSOptions.keyOf}.
   */
  starts: readonly Node[];
  /**
   * Returns candidate next nodes for the node being examined. BFS consumes the
   * iterable in order; when several routes have the same minimum length, this
   * order determines which route is retained. BFS does not call this function
   * for a node when `earlyExit` returns `true` for it.
   */
  neighbours: (node: Node) => Iterable<Node>;
  /**
   * Returns the identity used to decide whether two nodes represent the same
   * search position. BFS compares keys using JavaScript `Map` equality. Return
   * a stable primitive or canonical key for value-like objects such as Pixi
   * `Point`s; distinct `Point` instances with equal coordinates are otherwise
   * different keys. The first node encountered for a key determines its
   * retained route.
   */
  keyOf: (node: Node) => Key;
  /**
   * Optional test for generated neighbours. BFS calls it before `keyOf`; when
   * it returns `false`, that neighbour is ignored. Starts are not tested by
   * this function. See {@link bfs} for an example.
   */
  filter?: (node: Node) => boolean;
  /**
   * Optional goal test, called for each examined node before its neighbours
   * are requested. Returning `true` stops the search without expanding that
   * node. See {@link bfs} for an example.
   */
  earlyExit?: (node: Node) => boolean;
}

/**
 * The result of a {@link bfs} search. `found` and `visited` are JavaScript
 * `Map` objects: collections that associate keys with nodes. It contains:
 *
 * - `found`: the latest node found for each key;
 * - `visited`: all reached nodes, including nodes still waiting to be examined
 *   when `earlyExit` stops the search;
 * - `path`: the shortest path to a target according to the search.
 *
 * @see BFSOptions
 * @see bfs
 */
export interface BFSResult<Node, Key> {
  /**
   * A JavaScript `Map<Key, Node>` associates each key returned by `keyOf` with
   * the latest node seen for that key. It includes every start and each
   * generated neighbour accepted by `filter`, even when its key was seen
   * before. A later node replaces the earlier value. Use `found.get(key)` to
   * retrieve the latest node. Starts bypass `filter`.
   *
   * @see BFSOptions.keyOf
   */
  found: Map<Key, Node>;
  /**
   * A JavaScript `Map<Key, Node>` stores the first node found for each key.
   * It includes unique starts and accepted neighbours, even if `earlyExit`
   * stops before they are examined. Use `visited.has(key)` to check whether
   * the search reached a key.
   *
   * @see BFSOptions.keyOf
   */
  visited: Map<Key, Node>;
  /**
   * Returns the shortest path to a node identified by `target`, or `null` if
   * BFS never reached that key. Pass the target node's `keyOf` value. The
   * returned array starts with a start node and ends with the target. If
   * several shortest routes exist, BFS returns the first one found. A target
   * already reached still has a route if `earlyExit` stopped before it was
   * examined.
   *
   * @see BFSOptions.keyOf
   */
  path: (target: Key) => Node[] | null;
}

/**
 * Searches an unweighted graph breadth-first. See {@link BFSOptions} and
 * {@link BFSResult} for the input and result contracts.
 *
 * @example
 * import { Point } from "pixi.js";
 * import { bfs, isWalkable } from "@atzlt/rigidity/core";
 *
 * const map = [
 *   [false, false, false, false],
 *   [false, true, true, true],
 *   [false, true, false, true],
 * ];
 * const result = bfs<Point, string>({
 *   starts: [new Point(1, 1)],
 *   neighbours: (p) => [
 *     new Point(p.x + 1, p.y),
 *     new Point(p.x - 1, p.y),
 *     new Point(p.x, p.y + 1),
 *     new Point(p.x, p.y - 1),
 *   ],
 *   keyOf: (p) => `${p.x},${p.y}`,
 *   filter: (p) => isWalkable(map, p),
 * });
 * result.found.get("3,1"); // latest Point found for this key
 * result.path("3,1"); // [Point(1, 1), Point(2, 1), Point(3, 1)]
 *
 * @see BFSOptions
 * @see BFSResult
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
      let current = target;
      while (true) {
        result.unshift(visited.get(current)!);
        if (!parent.has(current)) break;
        current = parent.get(current)!;
      }
      return result;
    },
  };
}
