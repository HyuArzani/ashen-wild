'use client';

import { useEffect, useRef } from 'react';
import { TERRAIN_TILES, cellKey, decodeBitset, discoveredCellCount } from '@ashen/worldgen';
import type { GameRuntime, MapSnapshot } from '../game/runtime';
import { useStore } from '../lib/store';
import styles from './IslandMap.module.css';

/** Island overview with three-state fog of war and markers (02_GDD §4). */

const TERRAIN_COLOR: Readonly<Record<(typeof TERRAIN_TILES)[number], string>> = {
  deep_water: '#4C6B78',
  shallow_water: '#8299A3',
  sand: '#D8C9A0',
  grass: '#89916A',
  forest_floor: '#52634A',
  rock: '#7A746C',
};

const CHARCOAL = '#20232B';
const EMBER = '#D9B96C';
const BONE = '#E7DDC5';
const MIST = '#8299A3';
const BARK = '#80614C';

/** Render at a fixed pixel size per tile; CSS scales the canvas to fit. */
const PX_PER_TILE = 4;

function majorityTerrain(snapshot: MapSnapshot, cx: number, cy: number): number {
  const size = snapshot.discovery.cellSizeTiles;
  const counts = new Array<number>(TERRAIN_TILES.length).fill(0);
  for (let ty = cy * size; ty < Math.min((cy + 1) * size, snapshot.heightTiles); ty += 1) {
    for (let tx = cx * size; tx < Math.min((cx + 1) * size, snapshot.widthTiles); tx += 1) {
      const t = snapshot.terrain[ty * snapshot.widthTiles + tx] ?? 0;
      counts[t] = (counts[t] ?? 0) + 1;
    }
  }
  let best = 0;
  for (let i = 1; i < counts.length; i += 1) if ((counts[i] ?? 0) > (counts[best] ?? 0)) best = i;
  return best;
}

function draw(canvas: HTMLCanvasElement, snapshot: MapSnapshot): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { widthTiles, heightTiles, discovery } = snapshot;
  canvas.width = widthTiles * PX_PER_TILE;
  canvas.height = heightTiles * PX_PER_TILE;
  ctx.fillStyle = CHARCOAL;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // bit order mirrors isCellDiscovered in @ashen/worldgen: LSB-first within each byte
  const bits = decodeBitset(discovery.discoveredBits, Math.ceil((discovery.cellsWide * discovery.cellsHigh) / 8));
  const discovered = (cx: number, cy: number): boolean => {
    const idx = cy * discovery.cellsWide + cx;
    return ((bits[idx >> 3] ?? 0) & (1 << (idx & 7))) !== 0;
  };
  const cellPx = discovery.cellSizeTiles * PX_PER_TILE;

  for (let cy = 0; cy < discovery.cellsHigh; cy += 1) {
    for (let cx = 0; cx < discovery.cellsWide; cx += 1) {
      if (!discovered(cx, cy)) continue;
      const terrain = TERRAIN_TILES[majorityTerrain(snapshot, cx, cy)] ?? 'deep_water';
      ctx.fillStyle = TERRAIN_COLOR[terrain];
      ctx.globalAlpha = snapshot.visible.has(cellKey(cx, cy)) ? 1 : 0.45;
      ctx.fillRect(cx * cellPx, cy * cellPx, cellPx, cellPx);
    }
  }
  ctx.globalAlpha = 1;

  const px = (t: { tx: number; ty: number }): [number, number] => [(t.tx + 0.5) * PX_PER_TILE, (t.ty + 0.5) * PX_PER_TILE];
  const cellOf = (t: { tx: number; ty: number }): [number, number] => [Math.floor(t.tx / discovery.cellSizeTiles), Math.floor(t.ty / discovery.cellSizeTiles)];
  const marker = 7;
  ctx.lineWidth = 2;
  ctx.font = `${marker * 1.8}px system-ui, sans-serif`;
  ctx.textBaseline = 'top';

  const label = (text: string, x: number, y: number): void => {
    ctx.fillStyle = CHARCOAL;
    const w = ctx.measureText(text).width;
    ctx.fillRect(x - w / 2 - 2, y, w + 4, marker * 2.2);
    ctx.fillStyle = BONE;
    ctx.textAlign = 'center';
    ctx.fillText(text, x, y + 1);
  };

  for (const dock of snapshot.docks) {
    const [cx, cy] = cellOf(dock);
    if (!discovered(cx, cy)) continue;
    const [x, y] = px(dock);
    ctx.fillStyle = MIST;
    ctx.strokeStyle = CHARCOAL;
    ctx.fillRect(x - marker, y - marker, marker * 2, marker * 2);
    ctx.strokeRect(x - marker, y - marker, marker * 2, marker * 2);
  }

  for (const poi of snapshot.pois) {
    if (!poi.discovered) continue;
    const [x, y] = px(poi.tile);
    ctx.fillStyle = BARK;
    ctx.strokeStyle = BONE;
    ctx.beginPath();
    ctx.moveTo(x, y - marker * 1.3);
    ctx.lineTo(x + marker * 1.3, y);
    ctx.lineTo(x, y + marker * 1.3);
    ctx.lineTo(x - marker * 1.3, y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    label(poi.name, x, y + marker * 1.6);
  }

  const home = snapshot.camp ?? snapshot.spawn;
  {
    const [x, y] = px(home);
    ctx.fillStyle = BONE;
    ctx.strokeStyle = CHARCOAL;
    ctx.beginPath();
    ctx.moveTo(x, y - marker * 1.4);
    ctx.lineTo(x + marker * 1.3, y + marker);
    ctx.lineTo(x - marker * 1.3, y + marker);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    label(snapshot.camp ? 'Camp' : 'Spawn', x, y + marker * 1.4);
  }

  {
    const [x, y] = px(snapshot.player);
    ctx.fillStyle = EMBER;
    ctx.strokeStyle = CHARCOAL;
    ctx.beginPath();
    ctx.arc(x, y, marker, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}

export function IslandMap({ runtime }: { runtime: GameRuntime }) {
  const snapshot = useStore(runtime.map);
  const hud = useStore(runtime.hud);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas && snapshot) draw(canvas, snapshot);
  }, [snapshot]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') runtime.toggleMap();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [runtime]);

  const discoveredCells = snapshot ? discoveredCellCount(snapshot.discovery) : 0;
  const discoveredPct = snapshot ? Math.round((discoveredCells / (snapshot.discovery.cellsWide * snapshot.discovery.cellsHigh)) * 100) : 0;

  return (
    <div className={styles.backdrop} role="dialog" aria-modal="true" aria-label="Island map">
      <div className={styles.panel}>
        <div className={styles.header}>
          <h2 className={styles.title}>Island map</h2>
          <button type="button" className={styles.close} onClick={() => runtime.toggleMap()}>
            Close
          </button>
        </div>
        {snapshot ? (
          <div className={styles.mapWrap}>
            <canvas ref={canvasRef} className={styles.canvas} aria-label={`Island map, ${discoveredPct}% discovered`} />
            {discoveredCells === 0 && (
              <p className={styles.uncharted} role="status">
                Not yet charted. Walk the island to reveal it.
              </p>
            )}
          </div>
        ) : (
          <div className={styles.empty} role="status" aria-busy={!hud.ready}>
            {hud.ready ? 'Map unavailable for this island.' : 'Charting the island…'}
          </div>
        )}
        <div className={styles.legend} aria-hidden="true">
          <span className={styles.legendItem}>
            <svg className={styles.swatch} viewBox="0 0 14 14"><circle cx="7" cy="7" r="5" fill={EMBER} stroke={CHARCOAL} strokeWidth="1.5" /></svg>
            You
          </span>
          <span className={styles.legendItem}>
            <svg className={styles.swatch} viewBox="0 0 14 14"><polygon points="7,1 13,12 1,12" fill={BONE} stroke={CHARCOAL} strokeWidth="1.5" /></svg>
            {snapshot?.camp ? 'Camp' : 'Spawn'}
          </span>
          <span className={styles.legendItem}>
            <svg className={styles.swatch} viewBox="0 0 14 14"><rect x="2" y="2" width="10" height="10" fill={MIST} stroke={CHARCOAL} strokeWidth="1.5" /></svg>
            Dock
          </span>
          <span className={styles.legendItem}>
            <svg className={styles.swatch} viewBox="0 0 14 14"><polygon points="7,1 13,7 7,13 1,7" fill={BARK} stroke={BONE} strokeWidth="1.5" /></svg>
            Landmark
          </span>
          <span className={styles.legendItem}>Discovered {discoveredPct}%</span>
        </div>
      </div>
    </div>
  );
}
