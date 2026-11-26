'use client';

import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { createRuntime } from '../game/runtime';
import type { GameSession } from '../game/session';
import { createSessionForParams, parseSessionParams } from '../game/sessionFactory';
import { detectTouchDevice, loadSettings } from '../lib/settings';
import { useStore } from '../lib/store';
import { ClockWidget } from './ClockWidget';
import { ConnectionBanner } from './ConnectionBanner';
import { CraftingPanel } from './CraftingPanel';
import { DeathOverlay } from './DeathOverlay';
import { GameCanvas } from './GameCanvas';
import { Hotbar } from './Hotbar';
import { Hud } from './Hud';
import { InventoryPanel } from './InventoryPanel';
import { IslandMap } from './IslandMap';
import { NightVignette } from './NightVignette';
import { PartyList } from './PartyList';
import { PlacementBar } from './PlacementBar';
import { SettingsPanel } from './SettingsPanel';
import { SkillsPanel } from './SkillsPanel';
import { StoragePanel } from './StoragePanel';
import { Toasts } from './Toasts';
import { TouchControls } from './TouchControls';
import { TravelPanel } from './TravelPanel';
import styles from './PlayClient.module.css';

type Loaded = { status: 'loading' } | { status: 'ready'; session: GameSession };

/** Rendered only on the client (see PlayLoader), so browser APIs are safe here. */
export default function PlayClient() {
  const params = useSearchParams();
  const sessionParams = useMemo(() => parseSessionParams(params), [params]);
  const [runtime] = useState(() => createRuntime(loadSettings()));
  const [isTouch, setIsTouch] = useState(false);
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });
  const ui = useStore(runtime.ui);
  const hud = useStore(runtime.hud);
  const settings = useStore(runtime.settings);

  useEffect(() => {
    setIsTouch(detectTouchDevice());
  }, []);

  // Build the session for the requested mode; the scene is created once it resolves.
  useEffect(() => {
    if (sessionParams.mode === 'invalid') {
      runtime.ui.set((u) => ({ ...u, error: sessionParams.message }));
      return;
    }
    let cancelled = false;
    let active: GameSession | null = null;
    setLoaded({ status: 'loading' });
    createSessionForParams(sessionParams, runtime).then(
      (session) => {
        if (cancelled) {
          session.dispose();
          return;
        }
        active = session;
        runtime.hud.set((h) => ({ ...h, seed: session.seed }));
        setLoaded({ status: 'ready', session });
      },
      (err: unknown) => {
        if (cancelled) return;
        // the Hud renders ui.error with a "Back to menu" link
        runtime.ui.set((u) => ({ ...u, error: err instanceof Error ? err.message : 'The expedition could not start.' }));
      },
    );
    return () => {
      cancelled = true;
      active?.dispose();
    };
  }, [sessionParams, runtime]);

  // Escape: cancel placement, close storage, else close the open panel, else open settings.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      const u = runtime.ui.get();
      if (runtime.hud.get().placing) {
        runtime.submit({ type: 'place:cancel' });
        return;
      }
      if (u.storageOpen) {
        runtime.submit({ type: 'storage:close' });
        return;
      }
      if (!u.mapOpen && !u.settingsOpen && !u.inventoryOpen && !u.craftingOpen && !u.skillsOpen && !u.travelOpen) runtime.toggleSettings();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [runtime]);

  const showTouch = settings.showTouchControls ?? isTouch;
  const online = sessionParams.mode === 'host' || sessionParams.mode === 'join';

  return (
    <div className={styles.stage}>
      {loaded.status === 'ready' && <GameCanvas runtime={runtime} session={loaded.session} />}
      <NightVignette runtime={runtime} />
      <Hud runtime={runtime} />
      <ClockWidget runtime={runtime} />
      <Hotbar runtime={runtime} />
      <Toasts runtime={runtime} />
      {online && (
        <div className={styles.topRightStack}>
          <ConnectionBanner runtime={runtime} />
          <PartyList runtime={runtime} />
        </div>
      )}
      {showTouch && <TouchControls runtime={runtime} />}
      {hud.placing && <PlacementBar runtime={runtime} />}
      {ui.inventoryOpen && <InventoryPanel runtime={runtime} />}
      {ui.craftingOpen && <CraftingPanel runtime={runtime} />}
      {ui.storageOpen && <StoragePanel runtime={runtime} />}
      {ui.skillsOpen && <SkillsPanel runtime={runtime} />}
      {ui.travelOpen && <TravelPanel runtime={runtime} />}
      {ui.mapOpen && <IslandMap runtime={runtime} />}
      {ui.settingsOpen && <SettingsPanel runtime={runtime} />}
      {hud.respawnIn !== null && <DeathOverlay runtime={runtime} />}
    </div>
  );
}
