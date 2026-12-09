import React from 'react';
import './tokens.css';

export type ChipTone = 'neutral' | 'accent' | 'ok' | 'warn' | 'err';

export interface ChipProps {
  tone?: ChipTone;
  dot?: boolean;
  children: React.ReactNode;
  className?: string;
}

export const Chip: React.FC<ChipProps> = ({ tone = 'neutral', dot, children, className = '' }) => (
  <span className={`kb-chip${tone === 'neutral' ? '' : ` kb-chip--${tone}`} ${className}`}>
    {dot && <span className={`kb-dot${tone === 'neutral' ? '' : ` kb-dot--${tone}`}`} />}
    {children}
  </span>
);

export default Chip;
