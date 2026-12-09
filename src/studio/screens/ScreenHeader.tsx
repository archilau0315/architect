import React from 'react';

export const ScreenHeader: React.FC<{
  title: string;
  desc?: string;
  actions?: React.ReactNode;
}> = ({ title, desc, actions }) => (
  <div style={{ display: 'flex', alignItems: 'flex-end', gap: 12, marginBottom: 16 }}>
    <div>
      <h2 className="kb-title" style={{ margin: 0, fontSize: 18 }}>{title}</h2>
      {desc && <p className="kb-caption" style={{ margin: '3px 0 0' }}>{desc}</p>}
    </div>
    <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>{actions}</div>
  </div>
);
