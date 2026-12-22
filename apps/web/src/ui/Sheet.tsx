import type { ReactNode } from 'react';
import styles from './Sheet.module.css';
export function Sheet({ children, close }: { children: ReactNode; close: () => void }) {
  return <div className={styles.backdrop} onPointerDown={event => { if (event.target === event.currentTarget) close(); }}><section className={styles.sheet}>{children}</section></div>;
}
