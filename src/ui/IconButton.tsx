import React from 'react';
import './tokens.css';

export interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  active?: boolean;
}

/** 32px 圆形图标按钮，命中区靠外层 padding 保证 */
export const IconButton: React.FC<IconButtonProps> = ({
  label,
  active,
  children,
  className = '',
  ...rest
}) => (
  <button
    {...rest}
    aria-label={label}
    title={label}
    className={`kb-icon-btn${active ? ' kb-icon-btn--active' : ''} ${className}`}
  >
    {children}
  </button>
);

export default IconButton;
