import Phaser from 'phaser';
import type { GameRuntime } from './runtime';
import type { GameSession } from './session';
import { IslandScene, type IslandSceneData } from './IslandScene';

export interface CreateGameOptions {
  parent: HTMLElement;
  runtime: GameRuntime;
  session: GameSession;
}

/** Boots Phaser into `parent`. Only ever called from a client-side effect. */
export function createGame(opts: CreateGameOptions): Phaser.Game {
  const data: IslandSceneData = { runtime: opts.runtime, session: opts.session };
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: opts.parent,
    backgroundColor: '#20232b',
    scale: {
      mode: Phaser.Scale.RESIZE,
      width: '100%',
      height: '100%',
      autoRound: true,
    },
    render: { antialias: true, roundPixels: false, pixelArt: false },
    input: { activePointers: 3 },
    fps: { target: 60, min: 20 },
    disableContextMenu: true,
    scene: [],
  });
  game.scene.add('island', IslandScene, true, data);
  return game;
}
