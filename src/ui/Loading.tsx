import React from 'react';
import './tokens.css';

export interface LoadingProps {
  /** 给用户看的文案，多语言场景由调用方传 t() */
  label?: string;
  /** 行内使用：去掉外边距，跟在文字或按钮后面 */
  inline?: boolean;
  className?: string;
}

/** 加载态：统一转圈样式与位置，避免每个页面各写一个 spinner */
export const Loading: React.FC<LoadingProps> = ({ label, inline, className = '' }) => (
  <div
    className={`kb-loading${inline ? ' kb-loading--inline' : ''} ${className}`}
    role="status"
    aria-live="polite"
    aria-label={label || 'Loading'}
  >
    <span className="kb-spinner" />
    {label && <span>{label}</span>}
  </div>
);

export default Loading;
