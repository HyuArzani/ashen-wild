'use client';

import { useEffect } from 'react';
import type { GameRuntime } from '../game/runtime';
import { useStore } from '../lib/store';
import styles from './SkillsPanel.module.css';

/** Destination picker shown at a raft dock (02 §Travel). The whole party sails together. */
export function TravelPanel({ runtime }: { runtime: GameRuntime }) {
  const hud = useStore(runtime.hud);
  const connection = useStore(runtime.connection);
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') runtime.setTravelOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [runtime]);
  const travel = hud.travel;
  return (
    <div className={styles.backdrop} role="dialog" aria-modal="true" aria-label="Set sail">
      <div className={styles.panel}>
        <header className={styles.header}>
          <div>
            <h2 className={styles.title}>Set sail</h2>
            <p className={styles.subtitle}>{connection.mode === 'online' ? 'Everyone on this island sails together.' : 'The raft carries you and your supplies.'}</p>
          </div>
          <button type="button" className={styles.close} onClick={() => runtime.setTravelOpen(false)}>
            Close
          </button>
        </header>
        {!travel ? (
          <p className={styles.hint}>Walk up to the raft dock to choose a destination.</p>
        ) : (
          <>
            {travel.destinations.length === 0 ? (
              <p className={styles.hint}>No other islands are known yet.</p>
            ) : (
              <ul className={styles.list} data-testid="travel-list">
                {travel.destinations.map((d) => (
                  <li key={d.islandId} className={styles.row} aria-label={`Sail to ${d.name}`} data-island-id={d.islandId}>
                    <div className={styles.text}>
                      <span className={styles.name}>{d.name}</span>
                      <span className={styles.desc}>
                        Island {d.ordinal} of {d.total}
                        {d.hazards.length > 0 ? ` · Hazards: ${d.hazards.join(', ')}` : ''}
                      </span>
                      <span className={styles.desc}>Sailing saves this island first. Unfinished gathering is cancelled.</span>
                    </div>
                    <button type="button" className={styles.button} onClick={() => runtime.submit({ type: 'travel', dockEntityId: travel.dockEntityId, destinationIslandId: d.islandId })}>
                      Sail
                      <span className={styles.srOnly}> to {d.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {travel.unchartedCount > 0 && (
              <p className={styles.hint} data-testid="travel-uncharted">
                A further island is not yet charted. Its dock stays hidden until two island guardians have fallen.
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
