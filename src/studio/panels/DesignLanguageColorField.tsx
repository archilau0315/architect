import React from 'react';

/** 建筑常用色板：点一下就能用，不必记色号 */
const PRESETS: Array<{ name: string; nameEn: string; hex: string }> = [
  { name: '暖白', nameEn: 'Warm white', hex: '#F2EDE4' },
  { name: '米色', nameEn: 'Beige', hex: '#D8CBB8' },
  { name: '石材灰', nameEn: 'Stone gray', hex: '#9AA0A6' },
  { name: '木色', nameEn: 'Timber', hex: '#8B5E3C' },
  { name: '深棕', nameEn: 'Dark brown', hex: '#4A3728' },
  { name: '墨绿', nameEn: 'Forest', hex: '#5F7161' },
  { name: '砖红', nameEn: 'Brick red', hex: '#9C4A3C' },
  { name: '夯土黄', nameEn: 'Rammed earth', hex: '#C8A96A' },
  { name: '钢蓝', nameEn: 'Steel blue', hex: '#4A5A6A' },
  { name: '炭黑', nameEn: 'Charcoal', hex: '#2B2B2B' }
];

const HEX6 = /^#[0-9a-fA-F]{6}$/;

interface Props {
  label: string;
  value: string;
  placeholder?: string;
  zh: boolean;
  onChange: (value: string) => void;
}

/** 取色：色板点选 + 系统取色器 + 色号输入，旁边实时预览，避免让用户凭空回忆色值 */
const DesignLanguageColorField: React.FC<Props> = ({ label, value, placeholder, zh, onChange }) => {
  const hex = HEX6.test(value.trim()) ? value.trim() : '';

  return (
    <div className="kb-field">
      <span className="kb-field__label">{label}</span>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <label
          title={zh ? '打开取色器' : 'Open color picker'}
          style={{
            width: 32, height: 32, flex: '0 0 auto', borderRadius: 8, cursor: 'pointer',
            border: '1px solid var(--kb-line)', position: 'relative', overflow: 'hidden',
            background: hex || 'var(--kb-surface-3)'
          }}
        >
          <input
            type="color"
            value={hex || '#ffffff'}
            onChange={(e) => onChange(e.target.value.toUpperCase())}
            aria-label={label}
            style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer', border: 0, padding: 0 }}
          />
        </label>
        <input
          className="kb-input"
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          style={{ flex: 1, minWidth: 0 }}
        />
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {PRESETS.map((preset) => {
          const active = hex.toLowerCase() === preset.hex.toLowerCase();
          return (
            <button
              key={preset.hex}
              type="button"
              title={`${zh ? preset.name : preset.nameEn} ${preset.hex}`}
              aria-label={`${zh ? preset.name : preset.nameEn} ${preset.hex}`}
              onClick={() => onChange(preset.hex)}
              style={{
                width: 18, height: 18, padding: 0, borderRadius: '50%', cursor: 'pointer',
                background: preset.hex,
                border: active ? '2px solid var(--kb-accent)' : '1px solid var(--kb-line)',
                boxShadow: active ? '0 0 0 2px var(--kb-accent-soft)' : 'none'
              }}
            />
          );
        })}
      </div>
    </div>
  );
};

export default DesignLanguageColorField;
