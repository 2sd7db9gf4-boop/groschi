import { useEffect, type ReactNode } from 'react';

/** Нижня шторка з заголовком. full — на всю висоту екрана. */
export default function Sheet({ title, onClose, children, full, right }: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  full?: boolean;
  right?: ReactNode;
}) {
  useLockScroll();
  return (
    <>
      <div className="overlay" onClick={onClose} />
      <div className={`sheet ${full ? 'sheet-full' : ''}`}>
        <div className="sheet-grip" />
        <div className="sheet-head">
          <button className="link" onClick={onClose}>Закрити</button>
          <div className="title">{title}</div>
          {right ?? <span style={{ width: 60 }} />}
        </div>
        <div className="sheet-scroll" style={{ paddingBottom: 24 }}>{children}</div>
      </div>
    </>
  );
}

export function useLockScroll() {
  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = ''; };
  }, []);
}
