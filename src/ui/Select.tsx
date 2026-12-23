import React from 'react';
import './tokens.css';

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  hint?: string;
  error?: string;
}

/** 下拉：和 TextField 同一套标签/说明/错误版式，箭头用 CSS 画，配色随主题 */
export const Select: React.FC<SelectProps> = ({
  label,
  hint,
  error,
  className = '',
  children,
  ...rest
}) => (
  <label className={`kb-field ${className}`}>
    {label && <span className="kb-field__label">{label}</span>}
    <span className="kb-select-wrap">
      <select {...rest} className={`kb-input kb-select${error ? ' kb-input--error' : ''}`}>
        {children}
      </select>
      <span className="kb-select__caret" aria-hidden="true" />
    </span>
    {error ? (
      <span className="kb-field__hint kb-field__hint--error">{error}</span>
    ) : (
      hint && <span className="kb-field__hint">{hint}</span>
    )}
  </label>
);

export default Select;
