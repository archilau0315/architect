import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import './tokens.css';

export interface SheetProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export const Sheet: React.FC<SheetProps> = ({ open, title, onClose, children, footer }) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <>
      <div className="kb-scrim" onClick={onClose} />
      <aside className="kb-sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="kb-overlay__head">
          <span className="kb-overlay__title">{title}</span>
          <button className="kb-icon-btn" style={{ marginLeft: 'auto' }} onClick={onClose} aria-label="关闭">
            <X size={16} />
          </button>
        </div>
        <div className="kb-overlay__body">{children}</div>
        {footer && <div style={{ padding: 16, borderTop: '1px solid var(--kb-line)' }}>{footer}</div>}
      </aside>
    </>,
    document.body
  );
};

export default Sheet;
