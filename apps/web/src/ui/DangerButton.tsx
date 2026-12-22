import { useEffect, useState } from 'react';
import styles from '../ui/Sheet.module.css';

/** Two-tap destructive action button: first tap asks confirmation, second tap invokes `action`. */
export function DangerButton({
  children,
  resetKey,
  action,
}: {
  children: string;
  resetKey?: string;
  action: () => void;
}) {
  const [sure, setSure] = useState(false);
  useEffect(() => {
    setSure(false);
  }, [resetKey, children]);
  return (
    <button
      className={styles.danger}
      onClick={() => (sure ? action() : setSure(true))}
    >
      {sure ? 'Tap again to delete' : children}
    </button>
  );
}

