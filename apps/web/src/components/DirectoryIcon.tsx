import styles from './WorldDirectory.module.css';

export const DIRECTORY_ICON_ROOT = '/assets/ui/directory_icons';

/** Decorative pill icon (the text beside it carries the meaning). A missing file collapses to nothing; the box keeps its size so rows do not shift. */
export function DirectoryIcon({ file }: { file: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- fixed-size SVG masters, no optimisation wanted
    <img
      className={styles.icon}
      src={`${DIRECTORY_ICON_ROOT}/${file}`}
      alt=""
      width={16}
      height={16}
      aria-hidden="true"
      onError={(e) => {
        e.currentTarget.style.visibility = 'hidden';
      }}
    />
  );
}
