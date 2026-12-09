import React from 'react';
import './tokens.css';

export interface TextFieldProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string;
}

export const TextField: React.FC<TextFieldProps> = ({
  label,
  hint,
  error,
  className = '',
  ...rest
}) => (
  <label className={`kb-field ${className}`}>
    {label && <span className="kb-field__label">{label}</span>}
    <input {...rest} className={`kb-input${error ? ' kb-input--error' : ''}`} />
    {error ? (
      <span className="kb-field__hint" style={{ color: 'var(--kb-err)' }}>{error}</span>
    ) : (
      hint && <span className="kb-field__hint">{hint}</span>
    )}
  </label>
);

export default TextField;
