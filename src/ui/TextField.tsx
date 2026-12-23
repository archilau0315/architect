import React from 'react';
import './tokens.css';

export interface TextFieldProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string;
  /** 输入框右侧插槽：密码显隐、校验图标等 */
  trailing?: React.ReactNode;
  /** 只作用于输入框本身的附加类 */
  inputClassName?: string;
}

export const TextField: React.FC<TextFieldProps> = ({
  label,
  hint,
  error,
  trailing,
  inputClassName = '',
  className = '',
  ...rest
}) => {
  const inputClass = `kb-input${trailing ? ' kb-input--trailing' : ''}${error ? ' kb-input--error' : ''} ${inputClassName}`;
  return (
    <label className={`kb-field ${className}`}>
      {label && <span className="kb-field__label">{label}</span>}
      {trailing ? (
        <span className="kb-input-wrap">
          <input {...rest} className={inputClass} />
          <span className="kb-input__trailing">{trailing}</span>
        </span>
      ) : (
        <input {...rest} className={inputClass} />
      )}
      {error ? (
        <span className="kb-field__hint kb-field__hint--error">{error}</span>
      ) : (
        hint && <span className="kb-field__hint">{hint}</span>
      )}
    </label>
  );
};

export default TextField;
