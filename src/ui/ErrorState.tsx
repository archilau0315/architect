import React from 'react';
import './tokens.css';

export interface ErrorStateProps {
  title?: string;
  /** 原始错误信息，超长会折行 */
  message?: string;
  action?: React.ReactNode;
  className?: string;
}

/** 错误提示：整块用错误色描边，正文保持中性色，保证长报错也读得清 */
export const ErrorState: React.FC<ErrorStateProps> = ({
  title,
  message,
  action,
  className = ''
}) => (
  <div className={`kb-error ${className}`} role="alert">
    <span className="kb-error__icon" aria-hidden="true">
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
        <circle cx="8" cy="8" r="7" stroke="currentColor" strokeWidth="1.5" />
        <path d="M8 4.5v4M8 11h.01" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    </span>
    <span>
      {title && <span className="kb-error__title">{title}</span>}
      {message && <span className="kb-error__desc">{message}</span>}
    </span>
    {action && <span className="kb-error__action">{action}</span>}
  </div>
);

export default ErrorState;
