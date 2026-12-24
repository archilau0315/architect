import React from 'react';
import './tokens.css';

export type ChipTone = 'neutral' | 'accent' | 'ok' | 'warn' | 'err';

export interface ChipProps {
  tone?: ChipTone;
  dot?: boolean;
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}

export const Chip: React.FC<ChipProps> = ({ tone = 'neutral', dot, children, className = '', style }) => (
  <span className={`kb-chip${tone === 'neutral' ? '' : ` kb-chip--${tone}`} ${className}`} style={style}>
    {dot && <span className={`kb-dot${tone === 'neutral' ? '' : ` kb-dot--${tone}`}`} />}
    {children}
  </span>
);

export default Chip;
