import React from 'react';
import './tokens.css';

export interface ListRowProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  title: string;
  icon?: React.ReactNode;
  meta?: React.ReactNode;
  active?: boolean;
}

export const ListRow: React.FC<ListRowProps> = ({
  title,
  icon,
  meta,
  active,
  className = '',
  ...rest
}) => (
  <button {...rest} className={`kb-row${active ? ' kb-row--active' : ''} ${className}`}>
    {icon}
    <span className="kb-body" style={{ fontSize: 13 }}>{title}</span>
    {meta && <span className="kb-row__meta">{meta}</span>}
  </button>
);

export default ListRow;
