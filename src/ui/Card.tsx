import React from 'react';
import './tokens.css';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  flush?: boolean;
  hover?: boolean;
}

export const Card: React.FC<CardProps> = ({ flush, hover, className = '', children, ...rest }) => (
  <div
    {...rest}
    className={`kb-card${flush ? ' kb-card--flush' : ''}${hover ? ' kb-card--hover' : ''} ${className}`}
  >
    {children}
  </div>
);

export default Card;
