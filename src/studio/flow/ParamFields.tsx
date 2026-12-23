/**
 * 视频流程：按参数声明渲染属性面板字段
 * 组件不认识具体业务，只按 kind 渲染；隐藏条件由 showIf 决定。
 */
import React from 'react';
import { paramVisible } from './nodeTypes';
import { FlowAssetItem, FlowConfig, FlowParamDef, FlowValue } from './types';

interface Props {
  params: FlowParamDef[];
  config: FlowConfig;
  lang: 'zh' | 'en';
  assets: { images: FlowAssetItem[]; videos: FlowAssetItem[] };
  onChange: (patch: FlowConfig) => void;
  disabled?: boolean;
}

const fieldClass =
  's-input w-full rounded-[8px] border px-2.5 py-1.5 text-[12.5px] outline-none disabled:opacity-50';
const labelClass = 'mb-1 block text-[11px] font-medium';

const ParamFields: React.FC<Props> = ({ params, config, lang, assets, onChange, disabled }) => {
  const set = (key: string, value: FlowValue) => onChange({ [key]: value });

  return (
    <div className="grid gap-3">
      {params.map((param) => {
        if (!paramVisible(param, config)) return null;
        const title = `${param.label[lang]}`;
        const value = config[param.key];

        if (param.kind === 'number') {
          return (
            <label key={param.key}>
              <span className={`${labelClass} s-text-3`}>{title}</span>
              <input
                type="number"
                className={fieldClass}
                value={Number(value ?? 0)}
                min={param.min}
                max={param.max}
                disabled={disabled}
                onChange={(event) => set(param.key, Number(event.target.value))}
              />
            </label>
          );
        }

        if (param.kind === 'bool') {
          return (
            <label key={param.key} className="flex items-center gap-2 text-[12px]">
              <input
                type="checkbox"
                className="s-check"
                checked={Boolean(value)}
                disabled={disabled}
                onChange={(event) => set(param.key, event.target.checked)}
              />
              <span className="s-text-2">{title}</span>
            </label>
          );
        }

        if (param.kind === 'enum') {
          const options = param.options || [];
          return (
            <label key={param.key}>
              <span className={`${labelClass} s-text-3`}>{title}</span>
              <select
                className={fieldClass}
                value={String(value ?? '')}
                disabled={disabled}
                onChange={(event) => set(param.key, event.target.value)}
              >
                {options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {lang === 'zh' ? option.label : option.value}
                  </option>
                ))}
              </select>
            </label>
          );
        }

        if (param.kind === 'asset') {
          const list = param.asset === 'video' ? assets.videos : assets.images;
          return (
            <label key={param.key}>
              <span className={`${labelClass} s-text-3`}>{title}</span>
              <select
                className={fieldClass}
                value={String(value ?? '')}
                disabled={disabled}
                onChange={(event) => set(param.key, event.target.value)}
              >
                <option value="">{lang === 'zh' ? '请选择…' : 'Select…'}</option>
                {list.map((item) => (
                  <option key={item.url} value={item.url}>
                    {item.label}
                  </option>
                ))}
              </select>
              {param.hint && <span className="mt-1 block text-[10.5px] s-text-4">{param.hint[lang]}</span>}
              {list.length === 0 && (
                <span className="mt-1 block text-[10.5px] s-text-4">
                  {lang === 'zh' ? '这个项目还没有同类素材' : 'No such asset in this project yet'}
                </span>
              )}
            </label>
          );
        }

        if (param.kind === 'text') {
          return (
            <label key={param.key}>
              <span className={`${labelClass} s-text-3`}>{title}</span>
              <textarea
                className={`${fieldClass} resize-y leading-relaxed`}
                rows={param.rows || 4}
                value={String(value ?? '')}
                disabled={disabled}
                onChange={(event) => set(param.key, event.target.value)}
              />
            </label>
          );
        }

        return (
          <label key={param.key}>
            <span className={`${labelClass} s-text-3`}>{title}</span>
            <input
              className={fieldClass}
              value={String(value ?? '')}
              disabled={disabled}
              onChange={(event) => set(param.key, event.target.value)}
            />
          </label>
        );
      })}
    </div>
  );
};

export default ParamFields;
