import React from 'react';
import './tokens.css';

export interface TabItem {
  id: string;
  label: string;
}

export interface TabsProps {
  items: TabItem[];
  value: string;
  onChange: (id: string) => void;
}

export const Tabs: React.FC<TabsProps> = ({ items, value, onChange }) => (
  <div className="kb-tabs" role="tablist">
    {items.map((item) => (
      <button
        key={item.id}
        role="tab"
        aria-selected={item.id === value}
        onClick={() => onChange(item.id)}
        className={`kb-tab${item.id === value ? ' kb-tab--active' : ''}`}
      >
        {item.label}
      </button>
    ))}
  </div>
);

export default Tabs;
