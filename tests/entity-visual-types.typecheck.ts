import { Container } from "pixi.js";
import type { Entity, GameState } from "../src/core";
import type { EntityVisuals } from "../src/pixi";

interface Player extends Entity {
  type: "player";
  facing: "left" | "right";
}

interface Box extends Entity {
  type: "box";
  weight: number;
}

interface State extends GameState {
  entities: (Player | Box)[];
}

const visuals: EntityVisuals<State, "move"> = {
  player: (_ctx, player) => {
    player.facing satisfies Player["facing"];
    return { root: new Container(), order: (entity) => (entity.facing === "left" ? 0 : 1) };
  },
  box: {
    texture: (_box) => "box",
    tint: (box) => (box.weight > 5 ? 0x888888 : 0xffffff),
  },
};
const widened: EntityVisuals<GameState, "move"> = {};

// A visual registered for one entity type must not be assigned under another.
const invalidVisuals: EntityVisuals<State, "move"> = {
  // @ts-expect-error Box-only factory cannot render a Player.
  player: (_ctx, box: Box) => ({ root: new Container(), order: () => box.weight }),
};

void visuals;
void invalidVisuals;
void widened;
