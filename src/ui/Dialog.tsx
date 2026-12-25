import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import './tokens.css';

export interface DialogProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

type DialogTheme = 'light' | 'dark';

/**
 * 浮层挂在 body 上，读不到壳层的 data-theme，会一直套用 html 的暗色令牌。
 * 这里就近取一次主题，保证亮色页面弹出来的是亮色窗。
 */
function resolvePageTheme(): DialogTheme {
  const scoped = document.querySelector<HTMLElement>('.app-shell[data-theme], .kb-root[data-theme]');
  const scopedTheme = scoped?.getAttribute('data-theme');
  if (scopedTheme === 'light' || scopedTheme === 'dark') return scopedTheme;
  const root = document.documentElement;
  const rootTheme = root.getAttribute('data-theme');
  if (rootTheme === 'light' || rootTheme === 'dark') return rootTheme;
  return root.classList.contains('dark') ? 'dark' : 'light';
}

export const Dialog: React.FC<DialogProps> = ({ open, title, onClose, children, footer }) => {
  const [theme, setTheme] = useState<DialogTheme>(() => resolvePageTheme());

  useEffect(() => {
    if (!open) return;
    setTheme(resolvePageTheme());
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div className="kb-root" data-theme={theme}>
      <div className="kb-scrim" onClick={onClose} />
      <div className="kb-dialog" role="dialog" aria-modal="true" aria-label={title}>
        <div className="kb-overlay__head">
          <span className="kb-overlay__title">{title}</span>
          <button className="kb-icon-btn" style={{ marginLeft: 'auto' }} onClick={onClose} aria-label="关闭">
            <X size={16} />
          </button>
        </div>
        <div className="kb-overlay__body">{children}</div>
        {footer && (
          <div style={{ padding: 16, borderTop: '1px solid var(--kb-line)', display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};

export default Dialog;
