'use client';

import type { WorldRow } from '@ashen/protocol';
import { fullReason, islandCountText, islandDisplayName, lastPlayedText, worldAge, worldStatus } from '../lib/directory';
import { DirectoryIcon } from './DirectoryIcon';
import styles from './WorldDirectory.module.css';

interface Props {
  world: WorldRow;
  now: number;
  /** Show checkpoint island and last played (My worlds). */
  showProgress?: boolean;
  /** Join is unavailable while another join is in flight. */
  busy?: boolean;
  onJoin(world: WorldRow): void;
}

/** One world: name, owner, players pill, progress pill (only when objectives exist), status pill. A list row, not a card (03 §10a). */
export function WorldRowItem({ world, now, showProgress = false, busy = false, onJoin }: Props) {
  const status = worldStatus(world);
  const reason = fullReason(world);
  const reasonId = `world-${world.id}-reason`;
  const returning = world.characterId !== undefined;
  return (
    <li className={styles.row} data-testid="world-row" data-world-id={world.id} data-status={status.kind}>
      <div className={styles.rowMain}>
        <span className={styles.worldName} data-testid="world-name">
          {world.name}
        </span>
        <span className={styles.meta}>
          <span className={styles.metaItem}>
            <DirectoryIcon file="owner.svg" />
            <span data-testid="world-owner">{world.ownerDisplayName}</span>
          </span>
          <span className={styles.metaItem}>{world.members} {world.members === 1 ? 'member' : 'members'}</span>
          <span className={styles.metaItem} data-testid="world-islands">
            {islandCountText(world)}
          </span>
          <span className={styles.metaItem}>{worldAge(world.createdAt, now)}</span>
          {world.visibility === 'private' && (
            <span className={styles.metaItem}>
              <DirectoryIcon file="private.svg" />
              Private
            </span>
          )}
        </span>
        {showProgress && (
          <span className={styles.meta} data-testid="world-progress-line">
            {world.checkpointIslandId && (
              <span className={styles.metaItem}>
                Checkpoint: <span data-testid="world-checkpoint">{islandDisplayName(world.checkpointIslandId)}</span>
              </span>
            )}
            <span className={styles.metaItem} data-testid="world-last-played">
              {lastPlayedText(world.lastPlayedAt, now)}
            </span>
          </span>
        )}
        {world.code && (
          <span className={styles.meta}>
            <span className={styles.metaItem}>
              Private code <strong className={styles.code} data-testid="world-code">{world.code}</strong>
            </span>
          </span>
        )}
      </div>
      <div className={styles.pills}>
        <span className={styles.pill} data-testid="world-players" title="Players online / player cap">
          <DirectoryIcon file="players.svg" />
          {world.online}/{world.maxPlayers}
          <span className={styles.srOnly}> players online</span>
        </span>
        {world.objectives && (
          <span className={styles.pill} data-testid="world-progress" title="Objectives completed">
            {world.objectives.completed}/{world.objectives.total} objectives
          </span>
        )}
        <span className={`${styles.pill} ${styles[`status_${status.kind}`]}`} data-testid="world-status">
          <DirectoryIcon file={status.icon} />
          {status.label}
        </span>
      </div>
      <div className={styles.rowAction}>
        <button
          type="button"
          className={styles.joinButton}
          disabled={busy || reason !== null}
          aria-describedby={reason ? reasonId : undefined}
          onClick={() => onJoin(world)}
          data-testid="world-join"
        >
          {returning ? 'Continue' : 'Join'}
          <span className={styles.srOnly}> {world.name}</span>
        </button>
        {reason && (
          <span id={reasonId} className={styles.reason} data-testid="world-full-reason">
            {reason}
          </span>
        )}
      </div>
    </li>
  );
}
