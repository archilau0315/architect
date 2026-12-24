import React from 'react';
import './tokens.css';

export interface PanelProps extends Omit<React.HTMLAttributes<HTMLElement>, 'title'> {
  title?: React.ReactNode;
  actions?: React.ReactNode;
  footer?: React.ReactNode;
  /** 内容区不加内边距，交给表格、列表自己铺满 */
  flush?: boolean;
}

/** 面板：头部固定 56、内容独立滚动、底部操作条，替代各页面手写的卡片外壳 */
export const Panel: React.FC<PanelProps> = ({
  title,
  actions,
  footer,
  flush,
  className = '',
  children,
  ...rest
}) => (
  <section {...rest} className={`kb-panel ${className}`}>
    {(title || actions) && (
      <header className="kb-panel__head">
        {title && <span className="kb-panel__title">{title}</span>}
        {actions && <span className="kb-panel__actions">{actions}</span>}
      </header>
    )}
    <div className={`kb-panel__body${flush ? '' : ' kb-panel__body--pad'}`}>{children}</div>
    {footer && <footer className="kb-panel__foot">{footer}</footer>}
  </section>
);

export default Panel;
