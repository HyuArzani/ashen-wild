'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import type { AuthUser } from '@ashen/protocol';
import { createRuntime, isAnyPanelOpen } from '../game/runtime';
import { barsHeight } from '../game/boss/bossView';
import { NetSessionError } from '../game/NetSession';
import type { GameSession } from '../game/session';
import { createSessionForParams, parseSessionParams } from '../game/sessionFactory';
import { JoinError, SIGNED_OUT_CODE } from '../game/ticketJoin';
import { isHelloRefusal } from '../lib/directory';
import { bindAccount } from '../lib/identity';
import { detectTouchDevice, loadSettings } from '../lib/settings';
import { installKeyShield } from '../lib/keyShield';
import { useStore } from '../lib/store';
import { AudioBridge } from './AudioBridge';
import { BossBar } from './BossBar';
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
import { SatchelPanel } from './SatchelPanel';
import { SettingsPanel } from './SettingsPanel';
import { SkillsPanel } from './SkillsPanel';
import { StoragePanel } from './StoragePanel';
import { Toasts } from './Toasts';
import { TouchControls } from './TouchControls';
import { TravelPanel } from './TravelPanel';
import styles from './PlayClient.module.css';

type Loaded = { status: 'loading' } | { status: 'ready'; session: GameSession };

/** Hidden tabs shorter than this get no resume toast (scenario 13). */
const AWAY_TOAST_MIN_MS = 2000;

/** Rendered only on the client (see PlayLoader), so browser APIs are safe here. */
export default function PlayClient({ user }: { user: AuthUser }) {
  const router = useRouter();
  const params = useSearchParams();
  const sessionParams = useMemo(() => parseSessionParams(params), [params]);
  const [runtime] = useState(() => createRuntime(loadSettings()));
  const [isTouch, setIsTouch] = useState(false);
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const ui = useStore(runtime.ui);
  const hud = useStore(runtime.hud);
  const settings = useStore(runtime.settings);

  useEffect(() => {
    setIsTouch(detectTouchDevice());
  }, []);

  // Enter and Space on a focused HUD control, and anything typed into an input, must not also reach the game's key bindings (M12-03)
  useEffect(() => installKeyShield(), []);

  // Build the session for the requested mode; the scene is created once it resolves. `attempt` re-runs it from the Retry button.
  useEffect(() => {
    if (sessionParams.mode === 'invalid') {
      runtime.ui.set((u) => ({ ...u, error: sessionParams.message }));
      return;
    }
    bindAccount(user.id);
    let cancelled = false;
    let active: GameSession | null = null;
    setLoaded({ status: 'loading' });
    runtime.ui.set((u) => (u.error === null ? u : { ...u, error: null }));
    createSessionForParams(sessionParams, runtime, user).then(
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
        // the ticket (or the server) says the sign-in is gone: back to the sign-in page with a message
        if (err instanceof JoinError && err.code === SIGNED_OUT_CODE) {
          router.replace('/?notice=signed_out');
          return;
        }
        // the server refused the hello (full, not a member, banned, gone): back to the directory with the reason
        if (err instanceof NetSessionError && isHelloRefusal(err.code)) {
          router.replace(`/home?refused=${err.code}`);
          return;
        }
        // the Hud renders ui.error with Retry and "Back to menu"
        runtime.ui.set((u) => ({ ...u, error: err instanceof Error ? err.message : 'The expedition could not start.' }));
      },
    );
    return () => {
      cancelled = true;
      active?.dispose();
    };
  }, [sessionParams, runtime, attempt, user, router]);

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
      if (!isAnyPanelOpen(u)) runtime.toggleSettings();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [runtime]);

  // Tab background/resume (scenario 13). Phaser pauses its loop while hidden and the scene clamps
  // each step to 0.05 s, so a solo island does not jump on resume; online, the server kept simulating.
  useEffect(() => {
    let hiddenAt: number | null = null;
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now();
        return;
      }
      if (hiddenAt === null) return;
      const awayMs = Date.now() - hiddenAt;
      hiddenAt = null;
      if (awayMs < AWAY_TOAST_MIN_MS) return;
      const seconds = Math.round(awayMs / 1000);
      const online = runtime.connection.get().mode === 'online';
      runtime.toast(online ? `Away for ${seconds}s · the expedition kept going` : `Away for ${seconds}s · the island waited for you`, 'info');
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [runtime]);

  // Leave world: the server frees the seat first, then the directory loads (a plain navigation would only look like a dropped connection).
  const leaveWorld = async (): Promise<void> => {
    if (loaded.status === 'ready') await loaded.session.leave?.();
    router.push('/home');
  };

  const showTouch = settings.showTouchControls ?? isTouch;
  const online = sessionParams.mode === 'world';
  const panelOpen = isAnyPanelOpen(ui);
  const stageStyle = { '--ui-scale': settings.uiScale } as CSSProperties;

  return (
    <div className={styles.stage} style={stageStyle} data-testid="play-root" data-ui-scale={settings.uiScale}>
      {loaded.status === 'ready' && <GameCanvas runtime={runtime} session={loaded.session} />}
      <NightVignette runtime={runtime} />
      <AudioBridge runtime={runtime} />
      <div className={styles.uiLayer} style={{ ['--boss-h' as string]: `${barsHeight(hud.bossBars)}px` }}>
        <BossBar runtime={runtime} />
        <Hud runtime={runtime} onRetry={() => setAttempt((n) => n + 1)} />
        <ClockWidget runtime={runtime} />
        <Hotbar runtime={runtime} />
        <Toasts runtime={runtime} />
        {online && (
          <div className={styles.topRightStack}>
            <ConnectionBanner runtime={runtime} />
            <PartyList runtime={runtime} />
          </div>
        )}
        {showTouch && <TouchControls runtime={runtime} hidden={panelOpen} />}
        {hud.placing && <PlacementBar runtime={runtime} />}
        {ui.inventoryOpen && <InventoryPanel runtime={runtime} />}
        {ui.craftingOpen && <CraftingPanel runtime={runtime} />}
        {ui.storageOpen && <StoragePanel runtime={runtime} />}
        {ui.skillsOpen && <SkillsPanel runtime={runtime} />}
        {ui.travelOpen && <TravelPanel runtime={runtime} />}
        {ui.satchelOpen && <SatchelPanel runtime={runtime} />}
        {ui.mapOpen && <IslandMap runtime={runtime} />}
        {ui.settingsOpen && <SettingsPanel runtime={runtime} user={user} onLeave={online ? leaveWorld : undefined} />}
        {hud.respawnIn !== null && <DeathOverlay runtime={runtime} />}
      </div>
    </div>
  );
}
