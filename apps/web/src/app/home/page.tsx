import { requireSessionUser } from '@/app/api/_lib/session';
import { NewWorldForm } from '../../components/NewWorldForm';
import styles from '../page.module.css';

export const metadata = { title: 'Ashen Wilds — Expeditions' };

export default async function HomePage() {
  const user = await requireSessionUser();
  return (
    <main className={styles.main}>
      <section className={styles.card} aria-labelledby="title">
        <h1 id="title" className={styles.title}>
          ASHEN WILDS
        </h1>
        <p className={styles.subtitle}>Prototype build. Play solo in this tab, host an online expedition for up to four, or join a friend with their code.</p>
        <NewWorldForm user={user} />
        <p className={styles.hint}>Desktop: WASD or arrows to move, Space dodge, E interact, J attack, Q ability, M map, Esc settings. Touch: on-screen controls.</p>
      </section>
    </main>
  );
}
