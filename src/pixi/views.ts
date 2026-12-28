import { Container, Graphics, Sprite, Text } from "pixi.js";
import type { Texture } from "pixi.js";
import type { Entity, GameState } from "../core";
import type {
  EntitySpriteSpec,
  EntityView,
  EntityViewDefinition,
  FallbackMode,
  ViewContext,
} from "./view";

function isFactory<S extends GameState>(
  definition: EntityViewDefinition<S>,
): definition is {
  create(ctx: ViewContext<S>, entity: Entity): EntityView<S>;
} {
  return typeof (definition as { create?: unknown }).create === "function";
}

function resolveValue<S extends GameState, T>(
  value: T | ((entity: Entity, state: S) => T) | undefined,
  entity: Entity,
  state: S,
): T | undefined;
function resolveValue<S extends GameState, T>(
  value: T | ((entity: Entity, state: S) => T) | undefined,
  entity: Entity,
  state: S,
  fallback: T,
): T;
function resolveValue<S extends GameState, T>(
  value: T | ((entity: Entity, state: S) => T) | undefined,
  entity: Entity,
  state: S,
  fallback?: T,
): T | undefined {
  if (value === undefined) return fallback;
  return typeof value === "function"
    ? (value as (entity: Entity, state: S) => T)(entity, state)
    : value;
}

function resolveTexture<S extends GameState>(
  ref: Texture | string | undefined,
  ctx: ViewContext<S>,
): Texture | undefined {
  if (ref === undefined) return undefined;
  return typeof ref === "string" ? ctx.texture(ref) : ref;
}

interface SpriteView<S extends GameState> extends EntityView<S> {
  zBias: (entity: Entity, state: S) => number;
}

function createSpriteView<S extends GameState>(
  spec: EntitySpriteSpec<S>,
  ctx: ViewContext<S>,
): SpriteView<S> {
  const container = new Container();
  const sprite = new Sprite();
  container.addChild(sprite);

  const view: SpriteView<S> = {
    container,
    visual: sprite,
    zBias: (entity, state) => resolveValue(spec.zBias, entity, state, 0),
    update(entity, state) {
      const cell = ctx.cellSize;
      const texture = resolveTexture(resolveValue(spec.texture, entity, state), ctx);

      if (!texture) {
        sprite.visible = false;
        return;
      }
      sprite.texture = texture;
      sprite.visible = resolveValue(spec.visible, entity, state, true);
      sprite.alpha = resolveValue(spec.alpha, entity, state, 1);
      sprite.tint = resolveValue(spec.tint, entity, state, 0xffffff);

      const size = resolveValue(spec.size, entity, state, 0.9);
      const anchor = resolveValue(spec.anchor, entity, state, [0.5, 0.5] as const);
      const offset = resolveValue(spec.offset, entity, state, [0, 0] as const);
      const sourceWidth = texture.width || 1;
      const scale = (size * cell) / sourceWidth;

      sprite.anchor.set(anchor[0], anchor[1]);
      sprite.scale.set(scale);
      sprite.position.set((anchor[0] + offset[0]) * cell, (anchor[1] + offset[1]) * cell);
    },
  };
  return view;
}

function hashType(type: string): number {
  let hash = 0;
  for (let i = 0; i < type.length; i++) hash = (hash * 31 + type.charCodeAt(i)) | 0;
  return Math.abs(hash);
}

/** Dev-only fallback: a tinted tile with the entity type's initial. */
function createPlaceholderView<S extends GameState>(
  type: string,
  ctx: ViewContext<S>,
): EntityView<S> {
  const cell = ctx.cellSize;
  const container = new Container();
  const hue = hashType(type) % 360;
  const fill = hslToHex(hue, 55, 55);
  const size = cell * 0.72;
  const inset = (cell - size) / 2;

  const tile = new Graphics();
  tile.roundRect(inset, inset, size, size, size * 0.18).fill({ color: fill, alpha: 0.85 });
  container.addChild(tile);

  const label = new Text({
    text: (type.charAt(0) || "?").toUpperCase(),
    style: {
      fontFamily: ctx.theme.fontFamily,
      fontSize: Math.max(10, Math.round(cell * 0.34)),
      fontWeight: "700",
      fill: ctx.theme.textColor,
    },
  });
  label.anchor.set(0.5);
  label.position.set(cell / 2, cell / 2);
  container.addChild(label);

  return { container, zBias: () => 0 };
}

function hslToHex(h: number, s: number, l: number): number {
  const sat = s / 100;
  const light = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = sat * Math.min(light, 1 - light);
  const channel = (n: number) =>
    light - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return (
    (Math.round(channel(0) * 255) << 16) |
    (Math.round(channel(8) * 255) << 8) |
    Math.round(channel(4) * 255)
  );
}

/**
 * Creates the view for one entity: a factory when `definition` has `create`, a
 * sprite spec otherwise, or the configured fallback when no definition exists.
 * @param definition View definition for the entity's type.
 * @param ctx Runtime view context.
 * @param entity Entity being mounted.
 * @param fallback What to draw when the type has no definition.
 */
export function createEntityView<S extends GameState>(
  definition: EntityViewDefinition<S> | undefined,
  ctx: ViewContext<S>,
  entity: Entity,
  fallback: FallbackMode,
): EntityView<S> {
  if (definition) {
    if (isFactory(definition)) {
      return definition.create(ctx, entity);
    }
    return createSpriteView(definition, ctx);
  }
  if (fallback === "placeholder") {
    return createPlaceholderView(entity.type, ctx);
  }
  return { container: new Container(), zBias: () => 0 };
}
