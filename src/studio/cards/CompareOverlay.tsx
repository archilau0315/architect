/**
 * 变体对比浮层（E4）
 * 用途：并排看同一方案的 2-4 个版本，给出「像素差异度」与「结构相似度」，可随时换基准重算。
 * 边界：数值只用于方案方向比较，不是几何精度，不能当工程校核依据——界面常驻这句声明。
 * 挂载：与图片灯箱一致，卡片只发事件、浮层由 StudioCanvas 统一渲染，避开 tldraw 的点击拦截。
 */
import React, { useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { GitCompare, X } from 'lucide-react';
import { VariantGroup, VariantItem } from '../api/studioClient';

/** 卡片 → 画布：请求打开对比浮层 / 再生成一个版本 */
export const COMPARE_EVENT = 'studio:compare';
export const VARIANT_EVENT = 'studio:variant';

export type CompareRequest = { jobId: string };
export type VariantRequest = { jobId: string; prompt: string; title: string };
export type CompareError = { code?: string; message: string } | null;

type Props = {
  lang: string;
  group: VariantGroup | null;
  baselineId: string;
  loading: boolean;
  error: CompareError;
  onPickBaseline: (jobId: string) => void;
  onRetry: () => void;
  onClose: () => void;
};

const TEXT = {
  zh: {
    title: '方案版本对比',
    baselineIs: '基准版本：{name}',
    calculating: '正在计算差异…',
    baseline: '基准',
    setBaseline: '设为基准',
    pixel: '像素差异度',
    structure: '结构相似度',
    noStructure: '无法比较',
    noImage: '该版本没有图片',
    fail: '差异度计算失败',
    onlyOne: '这组方案目前只有 1 个版本，点卡片上的「新版」可以再生成一个版本。',
    close: '关闭',
    retry: '重新计算',
    schema: '数据库未升级：请先执行 database/variants.sql',
    note: '视觉差异度（仅用于方案方向比较；非几何精度，不可用于工程校核）'
  },
  en: {
    title: 'Variant comparison',
    baselineIs: 'Baseline: {name}',
    calculating: 'Measuring differences…',
    baseline: 'Baseline',
    setBaseline: 'Set as baseline',
    pixel: 'Pixel difference',
    structure: 'Structural similarity',
    noStructure: 'N/A',
    noImage: 'No image in this version',
    fail: 'Comparison failed',
    onlyOne: 'Only one version in this group. Use "New version" on the card to create another.',
    close: 'Close',
    retry: 'Recalculate',
    schema: 'Database not upgraded: run database/variants.sql first',
    note: 'Visual difference (for design direction comparison only; not geometric accuracy, not for engineering verification)'
  }
};

/** 一条指标：标签 + 数值 + 进度条，条长就是百分比 */
const Metric: React.FC<{ label: string; value: number | null; empty: string; color: string }> = ({
  label,
  value,
  empty,
  color
}) => (
  <div style={{ display: 'grid', gap: 4 }}>
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, fontSize: 11.5, color: 'rgba(255,255,255,0.7)' }}>
      <span>{label}</span>
      <span style={{ marginLeft: 'auto', color: '#fff', fontVariantNumeric: 'tabular-nums' }}>
        {value == null ? empty : `${value}%`}
      </span>
    </div>
    <div style={{ height: 4, borderRadius: 999, background: 'rgba(255,255,255,0.14)', overflow: 'hidden' }}>
      <div
        style={{
          width: `${Math.max(0, Math.min(100, value ?? 0))}%`,
          height: '100%',
          borderRadius: 999,
          background: color,
          transition: 'width 180ms'
        }}
      />
    </div>
  </div>
);

const CompareOverlay: React.FC<Props> = ({ lang, group, baselineId, loading, error, onPickBaseline, onRetry, onClose }) => {
  const copy = lang === 'en' ? TEXT.en : TEXT.zh;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // 最多并排 4 个；基准不在前 4 个时，用基准替换最后一个，保证对比对象始终能看到
  const items = useMemo<VariantItem[]>(() => {
    const all = group?.variants || [];
    if (all.length <= 4) return all;
    const head = all.slice(0, 4);
    if (head.some((item) => item.jobId === baselineId)) return head;
    const base = all.find((item) => item.jobId === baselineId);
    return base ? [...head.slice(0, 3), base] : head;
  }, [group, baselineId]);

  const baselineCaption = items.find((item) => item.jobId === baselineId)?.caption || '';

  const renderCell = (item: VariantItem) => {
    const isBaseline = item.jobId === baselineId;
    const diff = item.diff && item.diff.ok ? item.diff : null;
    return (
      <div
        key={item.jobId}
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          minWidth: 0,
          padding: 10,
          borderRadius: 10,
          border: `1px solid ${isBaseline ? '#5aa9ff' : 'rgba(255,255,255,0.16)'}`,
          background: isBaseline ? 'rgba(90,169,255,0.08)' : 'rgba(255,255,255,0.04)'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <span
            title={item.caption}
            style={{ color: '#fff', fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
          >
            {item.caption}
          </span>
          <span style={{ marginLeft: 'auto', flex: 'none' }}>
            {isBaseline ? (
              <span
                style={{
                  padding: '2px 8px',
                  borderRadius: 999,
                  fontSize: 10.5,
                  color: '#0b1220',
                  background: '#5aa9ff'
                }}
              >
                {copy.baseline}
              </span>
            ) : (
              <button
                type="button"
                disabled={loading}
                onClick={() => onPickBaseline(item.jobId)}
                style={{
                  padding: '3px 8px',
                  borderRadius: 6,
                  border: '1px solid rgba(255,255,255,0.28)',
                  background: 'transparent',
                  color: 'rgba(255,255,255,0.86)',
                  fontSize: 10.5,
                  cursor: loading ? 'default' : 'pointer'
                }}
              >
                {copy.setBaseline}
              </button>
            )}
          </span>
        </div>

        <div
          style={{
            display: 'grid',
            placeItems: 'center',
            minHeight: 160,
            borderRadius: 8,
            background: 'rgba(0,0,0,0.38)',
            overflow: 'hidden'
          }}
        >
          {item.imageUrl ? (
            <img
              src={item.imageUrl}
              alt={item.caption}
              draggable={false}
              style={{ display: 'block', maxWidth: '100%', maxHeight: '52vh', objectFit: 'contain' }}
            />
          ) : (
            <span style={{ color: 'rgba(255,255,255,0.5)', fontSize: 11.5 }}>{copy.noImage}</span>
          )}
        </div>

        <div style={{ display: 'grid', gap: 8 }}>
          {diff ? (
            <>
              <Metric label={copy.pixel} value={diff.pixelDiff} empty="—" color="#ff9f43" />
              <Metric label={copy.structure} value={diff.structureScore} empty={copy.noStructure} color="#5aa9ff" />
            </>
          ) : (
            <div style={{ fontSize: 11.5, lineHeight: 1.5, color: '#ff8a80' }}>
              {(item.diff && !item.diff.ok && item.diff.reason) || copy.fail}
            </div>
          )}
        </div>
      </div>
    );
  };

  return createPortal(
    <div
      data-studio-compare="1"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 2147483000,
        background: 'rgba(8, 10, 14, 0.94)',
        backdropFilter: 'blur(3px)',
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        padding: '16px 20px 14px'
      }}
    >
      <div onClick={(event) => event.stopPropagation()} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <GitCompare size={15} color="#fff" />
        <span style={{ color: '#fff', fontSize: 13.5, fontWeight: 600 }}>{copy.title}</span>
        <span style={{ color: 'rgba(255,255,255,0.6)', fontSize: 11.5 }}>
          {loading ? copy.calculating : baselineCaption ? copy.baselineIs.replace('{name}', baselineCaption) : ''}
        </span>
        <span style={{ flex: 1 }} />
        <button
          type="button"
          onClick={onClose}
          title={copy.close}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 30,
            height: 30,
            borderRadius: 8,
            border: '1px solid rgba(255,255,255,0.28)',
            background: 'transparent',
            color: '#fff',
            cursor: 'pointer'
          }}
        >
          <X size={16} />
        </button>
      </div>

      <div
        onClick={(event) => event.stopPropagation()}
        style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 10, overflow: 'auto' }}
      >
        {error ? (
          <div style={{ margin: 'auto', display: 'grid', gap: 10, justifyItems: 'center', maxWidth: 520 }}>
            <span style={{ color: '#ff8a80', fontSize: 12.5, textAlign: 'center', lineHeight: 1.6 }}>
              {error.code === 'VARIANT_SCHEMA_MISSING' ? copy.schema : error.message}
            </span>
            <button
              type="button"
              onClick={onRetry}
              style={{
                padding: '5px 12px',
                borderRadius: 8,
                border: '1px solid rgba(255,255,255,0.28)',
                background: 'rgba(255,255,255,0.06)',
                color: '#fff',
                fontSize: 12,
                cursor: 'pointer'
              }}
            >
              {copy.retry}
            </button>
          </div>
        ) : !group ? (
          <div style={{ margin: 'auto', color: 'rgba(255,255,255,0.7)', fontSize: 12.5 }}>{copy.calculating}</div>
        ) : (
          <>
            <div
              style={{
                display: 'grid',
                gap: 14,
                gridTemplateColumns: `repeat(${Math.max(items.length, 1)}, minmax(0, 1fr))`,
                opacity: loading ? 0.6 : 1,
                transition: 'opacity 150ms'
              }}
            >
              {items.map(renderCell)}
            </div>
            {items.length < 2 ? (
              <div style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12, textAlign: 'center' }}>{copy.onlyOne}</div>
            ) : null}
          </>
        )}
      </div>

      {/* 口径声明常驻：数值只用于方案方向比较 */}
      <div style={{ color: 'rgba(255,255,255,0.55)', fontSize: 11.5, textAlign: 'center' }}>
        {(lang === 'en' ? TEXT.en.note : group?.note || TEXT.zh.note)}
      </div>
    </div>,
    document.body
  );
};

export default CompareOverlay;
