import React from 'react';
import './tokens.css';

export type ButtonVariant = 'primary' | 'tonal' | 'ghost' | 'danger';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: 'md' | 'sm';
  block?: boolean;
  loading?: boolean;
  icon?: React.ReactNode;
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'primary',
  size = 'md',
  block,
  loading,
  icon,
  children,
  className = '',
  disabled,
  ...rest
}) => (
  <button
    {...rest}
    disabled={disabled || loading}
    className={`kb-btn kb-btn--${variant}${size === 'sm' ? ' kb-btn--sm' : ''}${block ? ' kb-btn--block' : ''} ${className}`}
  >
    {loading ? <span className="kb-spinner" /> : icon}
    {children}
  </button>
);

export default Button;
