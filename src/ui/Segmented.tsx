import React from 'react';
import './tokens.css';

export interface SegmentedProps {
  items: Array<{ id: string; label: string; icon?: React.ReactNode }>;
  value: string;
  onChange: (id: string) => void;
}

export const Segmented: React.FC<SegmentedProps> = ({ items, value, onChange }) => (
  <div className="kb-seg" role="group">
    {items.map((item) => (
      <button
        key={item.id}
        onClick={() => onChange(item.id)}
        aria-pressed={item.id === value}
        className={`kb-seg__item${item.id === value ? ' kb-seg__item--active' : ''}`}
      >
        {item.icon}
        {item.label}
      </button>
    ))}
  </div>
);

export default Segmented;
