'use client';

import { useEffect, useRef, useState } from 'react';
import type { IslandBiome } from '@ashen/game-data';
import { TERRAIN_TILES, cellKey, decodeBitset, discoveredCellCount } from '@ashen/worldgen';
import { CHECKPOINT_BADGE_TIP, MAP_ICON_MANIFEST } from '../game/assets';
import { WAYSTONE_POI_ID, checkpointMapSummary } from '../game/checkpoint';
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

type Palette = Readonly<Record<(typeof TERRAIN_TILES)[number], string>>;

/** Map land colours follow the island's biome (03 §4); water stays shared. Temperate and woodland keep the original palette. */
const BIOME_PALETTE: Readonly<Record<IslandBiome, Palette>> = {
  temperate: TERRAIN_COLOR,
  woodland: TERRAIN_COLOR,
  swamp: { ...TERRAIN_COLOR, sand: '#9A9272', grass: '#6B7050', forest_floor: '#3F4A3A', rock: '#5B5750' },
  frost: { ...TERRAIN_COLOR, sand: '#CFD3CF', grass: '#A9B8B2', forest_floor: '#7F9490', rock: '#8C92A0' },
  volcanic: { ...TERRAIN_COLOR, sand: '#7A6A5A', grass: '#4B4543', forest_floor: '#38302F', rock: '#5A4F4A' },
};

const CHARCOAL = '#20232B';
const EMBER = '#D9B96C';
const BONE = '#E7DDC5';
const MIST = '#8299A3';
const BARK = '#80614C';
const POISON = '#8E9C3C';
const VENT = '#C0714F';

/** Render at a fixed pixel size per tile; CSS scales the canvas to fit. */
const PX_PER_TILE = 4;

type IconKey = 'waystone' | 'checkpoint' | 'boss_lair' | 'final_gate' | 'roaming_boss' | 'guardian_alive' | 'guardian_defeated' | 'final_gate_open';
const ICON_KEYS: readonly IconKey[] = ['waystone', 'checkpoint', 'boss_lair', 'final_gate', 'roaming_boss', 'guardian_alive', 'guardian_defeated', 'final_gate_open'];
type Icons = Partial<Record<IconKey, HTMLImageElement>>;

/** Loads the waystone, checkpoint, boss lair and final gate SVG icons once; the map draws flat-shape stand-ins until they arrive. */
function useMapIcons(): Icons {
  const [icons, setIcons] = useState<Icons>({});
  useEffect(() => {
    let live = true;
    for (const key of ICON_KEYS) {
      const img = new Image();
      img.onload = () => {
        if (live) setIcons((prev) => ({ ...prev, [key]: img }));
      };
      img.src = MAP_ICON_MANIFEST[key].url;
    }
    return () => {
      live = false;
    };
  }, []);
  return icons;
}

/** Map icons are authored on a 24-unit canvas; drawn at this many canvas pixels. */
const ICON_PX = 22;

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

function draw(canvas: HTMLCanvasElement, snapshot: MapSnapshot, icons: Icons, palette: Palette): void {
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
      ctx.fillStyle = palette[terrain];
      ctx.globalAlpha = snapshot.visible.has(cellKey(cx, cy)) ? 1 : 0.45;
      ctx.fillRect(cx * cellPx, cy * cellPx, cellPx, cellPx);
    }
  }
  ctx.globalAlpha = 1;

  const px = (t: { tx: number; ty: number }): [number, number] => [(t.tx + 0.5) * PX_PER_TILE, (t.ty + 0.5) * PX_PER_TILE];

  // hazards on discovered ground: pools as a dashed olive disc, vents as an ember ring with a dot (shape differs, not just colour)
  for (const hz of snapshot.hazards) {
    if (!hz.discovered) continue;
    const [x, y] = px(hz.tile);
    const r = hz.radiusTiles * PX_PER_TILE;
    ctx.save();
    ctx.lineWidth = 2;
    if (hz.hazardId === 'poison_pool') {
      ctx.fillStyle = 'rgba(142, 156, 60, 0.45)';
      ctx.strokeStyle = POISON;
      ctx.setLineDash([5, 4]);
    } else {
      ctx.fillStyle = 'rgba(192, 113, 79, 0.3)';
      ctx.strokeStyle = VENT;
    }
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    if (hz.hazardId === 'heat_vent') {
      ctx.setLineDash([]);
      ctx.fillStyle = VENT;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(2, r * 0.3), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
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
    if (poi.poiId === WAYSTONE_POI_ID && icons.waystone) {
      ctx.drawImage(icons.waystone, x - ICON_PX / 2, y - ICON_PX / 2, ICON_PX, ICON_PX);
      label(poi.name, x, y + ICON_PX / 2);
      continue;
    }
    // M14: a lair shows whether its guardian stands or has fallen; the gate shows open or sealed
    const lairIcon = snapshot.boss.guardian ? (snapshot.boss.guardian.alive ? icons.guardian_alive : icons.guardian_defeated) : icons.boss_lair;
    const gateIcon = snapshot.boss.gate?.open ? icons.final_gate_open : icons.final_gate;
    const special = poi.poiId === 'boss_lair' ? (lairIcon ?? icons.boss_lair) : poi.poiId === 'final_gate' ? (gateIcon ?? icons.final_gate) : undefined;
    if (special) {
      ctx.drawImage(special, x - ICON_PX / 2, y - ICON_PX / 2, ICON_PX, ICON_PX);
      label(poi.name, x, y + ICON_PX / 2);
      continue;
    }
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

  // roaming bosses: a dashed circle over the arena they hold, drawn through the fog (the announcement already told everyone)
  for (const r of snapshot.boss.roaming) {
    const [x, y] = px(r.tile);
    ctx.strokeStyle = '#E8455A';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.arc(x, y, r.radiusTiles * PX_PER_TILE, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineWidth = 1;
    if (icons.roaming_boss) ctx.drawImage(icons.roaming_boss, x - ICON_PX / 2, y - ICON_PX / 2, ICON_PX, ICON_PX);
    label(r.name, x, y + ICON_PX / 2);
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

  // the checkpoint badge: a pin whose tip sits on the top edge of the checkpoint's own icon, drawn above it
  if (snapshot.checkpoint) {
    const [x, y] = px(snapshot.checkpoint.tile);
    const stoneIcon = snapshot.checkpoint.anchor === 'waystone' && icons.waystone;
    const top = y - (stoneIcon ? ICON_PX / 2 : marker * 1.4);
    const k = ICON_PX / MAP_ICON_MANIFEST.checkpoint.width;
    if (icons.checkpoint) {
      ctx.drawImage(icons.checkpoint, x - CHECKPOINT_BADGE_TIP.x * k, top - CHECKPOINT_BADGE_TIP.y * k, ICON_PX, ICON_PX);
    } else {
      ctx.fillStyle = EMBER;
      ctx.strokeStyle = CHARCOAL;
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x + marker * 0.8, top - marker * 1.1);
      ctx.lineTo(x + marker * 0.8, top - marker * 2.3);
      ctx.lineTo(x - marker * 0.8, top - marker * 2.3);
      ctx.lineTo(x - marker * 0.8, top - marker * 1.1);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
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

/** The map's boss facts as sentences, so nothing rests on the icons or their colour. */
export function bossNotes(snapshot: MapSnapshot): string[] {
  const notes: string[] = [];
  const g = snapshot.boss.guardian;
  if (g) notes.push(g.alive ? `Guardian: ${g.name} stands in its lair.` : `Guardian: ${g.name} is defeated${g.respawnText ? `. ${g.respawnText}` : ''}.`);
  for (const r of snapshot.boss.roaming) notes.push(`${r.name} roams the circled area.`);
  if (snapshot.boss.gate) notes.push(snapshot.boss.gate.open ? 'Final Gate: open.' : `Final Gate: ${snapshot.boss.gate.delivered} of ${snapshot.boss.gate.required} relics placed.`);
  return notes;
}

export function IslandMap({ runtime }: { runtime: GameRuntime }) {
  const snapshot = useStore(runtime.map);
  const hud = useStore(runtime.hud);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const icons = useMapIcons();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas && snapshot) draw(canvas, snapshot, icons, BIOME_PALETTE[hud.biome]);
  }, [snapshot, icons, hud.biome]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') runtime.toggleMap();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [runtime]);

  const discoveredCells = snapshot ? discoveredCellCount(snapshot.discovery) : 0;
  const discoveredPct = snapshot ? Math.round((discoveredCells / (snapshot.discovery.cellsWide * snapshot.discovery.cellsHigh)) * 100) : 0;

  const checkpointNote = snapshot ? checkpointMapSummary({ marker: snapshot.checkpoint, elsewhere: snapshot.checkpointElsewhere }) : '';
  const hasWaystone = !!snapshot?.pois.some((p) => p.poiId === WAYSTONE_POI_ID && p.discovered);
  const hasLair = !!snapshot?.pois.some((p) => p.poiId === 'boss_lair' && p.discovered);
  const hasGate = !!snapshot?.pois.some((p) => p.poiId === 'final_gate' && p.discovered);
  const seenHazards = new Set((snapshot?.hazards ?? []).filter((h) => h.discovered).map((h) => h.hazardId));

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
            <canvas
              ref={canvasRef}
              className={styles.canvas}
              data-checkpoint-anchor={snapshot.checkpoint?.anchor ?? ''}
              aria-label={`Island map, ${discoveredPct}% discovered${checkpointNote ? `. ${checkpointNote}` : ''}`}
            />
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
        {snapshot && bossNotes(snapshot).length > 0 && (
          <ul className={styles.bossNotes} data-testid="map-boss-notes" aria-label="Bosses">
            {bossNotes(snapshot).map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        )}
        {checkpointNote && (
          <p className={styles.checkpointNote} role="status" data-testid="map-checkpoint-note">
            {checkpointNote}
          </p>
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
          {hasWaystone && (
            <span className={styles.legendItem}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className={styles.swatch} src={MAP_ICON_MANIFEST.waystone.url} alt="" />
              Waystone
            </span>
          )}
          {hasLair && (
            <span className={styles.legendItem}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className={styles.swatch} src={MAP_ICON_MANIFEST.boss_lair.url} alt="" />
              Lair
            </span>
          )}
          {hasGate && (
            <span className={styles.legendItem}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className={styles.swatch} src={MAP_ICON_MANIFEST.final_gate.url} alt="" />
              Gate
            </span>
          )}
          {(snapshot?.boss.roaming.length ?? 0) > 0 && (
            <span className={styles.legendItem}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className={styles.swatch} src={MAP_ICON_MANIFEST.roaming_boss.url} alt="" />
              Roaming boss
            </span>
          )}
          {seenHazards.has('poison_pool') && (
            <span className={styles.legendItem}>
              <svg className={styles.swatch} viewBox="0 0 14 14"><circle cx="7" cy="7" r="5.5" fill="rgba(142,156,60,0.45)" stroke={POISON} strokeWidth="1.5" strokeDasharray="3 2" /></svg>
              Poison
            </span>
          )}
          {seenHazards.has('heat_vent') && (
            <span className={styles.legendItem}>
              <svg className={styles.swatch} viewBox="0 0 14 14"><circle cx="7" cy="7" r="5.5" fill="rgba(192,113,79,0.3)" stroke={VENT} strokeWidth="1.5" /><circle cx="7" cy="7" r="2" fill={VENT} /></svg>
              Heat vent
            </span>
          )}
          {snapshot?.checkpoint && (
            <span className={styles.legendItem}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className={styles.swatch} src={MAP_ICON_MANIFEST.checkpoint.url} alt="" />
              Checkpoint
            </span>
          )}
          <span className={styles.legendItem}>Discovered {discoveredPct}%</span>
        </div>
      </div>
    </div>
  );
}
