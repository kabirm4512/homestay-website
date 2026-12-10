'use client';

import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

/**
 * Bottom sheet within the phone-width column: backdrop, Escape and the close button close
 * it; focus moves into it while open and back afterwards.
 */
export default function Sheet({
  open,
  onClose,
  title,
  closeLabel,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  closeLabel: string;
  children: React.ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center" role="presentation">
      <button type="button" aria-label={closeLabel} tabIndex={-1} className="absolute inset-0 bg-forest-950/50" onClick={onClose} />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className="relative w-full max-w-[440px] max-h-[88dvh] overflow-y-auto rounded-t-3xl bg-white shadow-2xl outline-none pb-[max(16px,env(safe-area-inset-bottom))]"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-2 bg-white px-5 pt-4 pb-2">
          <h2 className="font-serif text-lg font-bold text-forest-950">{title}</h2>
          <button type="button" onClick={onClose} aria-label={closeLabel} className="w-11 h-11 -mr-2 rounded-full flex items-center justify-center text-forest-700 hover:bg-sand-100">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="px-5 pb-4">{children}</div>
      </div>
    </div>
  );
}
