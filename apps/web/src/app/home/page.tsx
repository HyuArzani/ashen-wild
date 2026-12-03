import { requireSessionUser } from '@/app/api/_lib/session';
import { WorldDirectory } from '../../components/WorldDirectory';
import styles from '../../components/WorldDirectory.module.css';

export const metadata = { title: 'Ashen Wilds — World directory' };

export default async function HomePage({ searchParams }: { searchParams: Promise<{ refused?: string | string[] }> }) {
  const user = await requireSessionUser();
  const { refused } = await searchParams;
  return (
    <main className={styles.main}>
      <section className={styles.card} aria-label="World directory">
        <WorldDirectory user={user} refused={Array.isArray(refused) ? refused[0] : refused} />
      </section>
    </main>
  );
}
