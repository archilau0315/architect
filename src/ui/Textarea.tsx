import React from 'react';
import './tokens.css';

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  hint?: string;
  error?: string;
  /** 只作用于多行输入框本身的附加类 */
  inputClassName?: string;
}

/** 多行输入：沿用输入框令牌，高度自适应，可纵向拖拽 */
export const Textarea: React.FC<TextareaProps> = ({
  label,
  hint,
  error,
  rows = 3,
  className = '',
  inputClassName = '',
  ...rest
}) => (
  <label className={`kb-field ${className}`}>
    {label && <span className="kb-field__label">{label}</span>}
    <textarea
      {...rest}
      rows={rows}
      className={`kb-input kb-textarea${error ? ' kb-input--error' : ''} ${inputClassName}`}
    />
    {error ? (
      <span className="kb-field__hint kb-field__hint--error">{error}</span>
    ) : (
      hint && <span className="kb-field__hint">{hint}</span>
    )}
  </label>
);

export default Textarea;
