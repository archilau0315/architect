import React from 'react';
import TextField from '../src/ui/TextField';

interface InputFieldProps {
  label: string;
  type: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  id: string;
  showToggle?: boolean;
  toggleState?: boolean;
  onToggle?: () => void;
  maxLength?: number;
  /** 保留旧接口：聚焦态现在由 .kb-input:focus 统一处理 */
  isFocused?: boolean;
  hasError?: boolean;
  hasSuccess?: boolean;
  onFocus?: () => void;
  onBlur?: () => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  errorMessage?: string;
}

const CheckIcon = () => (
  <svg width={16} height={16} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
  </svg>
);

const ErrorIcon = () => (
  <svg width={16} height={16} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
  </svg>
);

const EyeOnIcon = () => (
  <svg width={16} height={16} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
    <path strokeLinecap="round" strokeLinejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
  </svg>
);

const EyeOffIcon = () => (
  <svg width={16} height={16} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.242M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" />
  </svg>
);

const InputField: React.FC<InputFieldProps> = ({
  label,
  type,
  value,
  onChange,
  placeholder,
  id,
  showToggle = false,
  toggleState,
  onToggle,
  maxLength,
  hasError = false,
  hasSuccess = false,
  onFocus,
  onBlur,
  onKeyDown,
  errorMessage
}) => {
  const inputType = showToggle && toggleState ? 'text' : type;

  let trailing: React.ReactNode;
  if (showToggle && onToggle) {
    trailing = (
      <button
        type="button"
        onClick={onToggle}
        className="kb-input__toggle"
        aria-label={toggleState ? '隐藏密码' : '显示密码'}
      >
        {toggleState ? <EyeOffIcon /> : <EyeOnIcon />}
      </button>
    );
  } else if (hasSuccess && !value) {
    trailing = (
      <span className="kb-input__status" style={{ color: 'var(--kb-ok)' }}>
        <CheckIcon />
      </span>
    );
  } else if (hasError) {
    trailing = (
      <span className="kb-input__status" style={{ color: 'var(--kb-err)' }}>
        <ErrorIcon />
      </span>
    );
  }

  return (
    <TextField
      id={id}
      label={label}
      type={inputType}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      maxLength={maxLength}
      error={hasError ? errorMessage : undefined}
      trailing={trailing}
      onFocus={onFocus}
      onBlur={onBlur}
      onKeyDown={onKeyDown}
      autoComplete="off"
      autoCorrect="off"
      autoCapitalize="off"
      spellCheck={false}
    />
  );
};

export default InputField;
