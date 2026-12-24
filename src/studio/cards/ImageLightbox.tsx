/**
 * 图片灯箱（v1）
 * 用途：画布上的图片卡太小、看不清细节，点开后全屏查看，并可左右切换同画布其它结果。
 * 实现：portal 到 body，绕开 tldraw 画布的缩放/裁剪；只读展示，不改任何数据。
 */
import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Download, X } from 'lucide-react';

export type LightboxItem = { url: string; title?: string; prompt?: string };

/** 卡片内只发事件，灯箱统一挂在画布外层渲染（避开 tldraw 的事件与层级干扰） */
export const LIGHTBOX_EVENT = 'studio:lightbox';
export type LightboxRequest = { items: LightboxItem[]; index: number };

type Props = {
  items: LightboxItem[];
  startIndex: number;
  lang: string;
  onClose: () => void;
};

const TEXT = {
  zh: { close: '关闭', prev: '上一张', next: '下一张', download: '下载原图', of: '共' },
  en: { close: 'Close', prev: 'Previous', next: 'Next', download: 'Download', of: 'of' }
};

const ImageLightbox: React.FC<Props> = ({ items, startIndex, lang, onClose }) => {
  const [index, setIndex] = useState(() => Math.min(Math.max(startIndex, 0), Math.max(items.length - 1, 0)));
  const copy = lang === 'en' ? TEXT.en : TEXT.zh;
  const total = items.length;
  const current = items[index];

  const step = useCallback(
    (delta: number) => {
      if (total < 2) return;
      setIndex((prev) => (prev + delta + total) % total);
    },
    [total]
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        step(-1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        step(1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, step]);

  if (!current) return null;

  return createPortal(
    <div
      data-studio-lightbox="1"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 2147483000,
        background: 'rgba(8, 10, 14, 0.92)',
        backdropFilter: 'blur(3px)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 10,
        padding: '48px 56px 24px'
      }}
    >
      {/* 顶部：计数 + 下载 + 关闭 */}
      <div
        onClick={(event) => event.stopPropagation()}
        style={{ position: 'absolute', top: 14, left: 0, right: 0, display: 'flex', alignItems: 'center', gap: 10, padding: '0 18px' }}
      >
        <span style={{ color: '#fff', fontSize: 13, opacity: 0.9 }}>
          {current.title || (lang === 'en' ? 'Image' : '图片')}
          {total > 1 ? ` · ${index + 1} / ${total}` : ''}
        </span>
        <span style={{ flex: 1 }} />
        <a
          href={current.url}
          download
          target="_blank"
          rel="noreferrer"
          title={copy.download}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: '#fff', fontSize: 12.5, textDecoration: 'none', opacity: 0.9 }}
        >
          <Download size={15} />
          {copy.download}
        </a>
        <button
          type="button"
          onClick={onClose}
          title={copy.close}
          style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 30, height: 30, borderRadius: 8, border: '1px solid rgba(255,255,255,0.28)', background: 'transparent', color: '#fff', cursor: 'pointer' }}
        >
          <X size={16} />
        </button>
      </div>

      <img
        src={current.url}
        alt={current.title || ''}
        onClick={(event) => event.stopPropagation()}
        style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', borderRadius: 6, boxShadow: '0 18px 60px rgba(0,0,0,0.55)' }}
      />

      {current.prompt ? (
        <div
          onClick={(event) => event.stopPropagation()}
          style={{ maxWidth: 900, color: 'rgba(255,255,255,0.72)', fontSize: 12.5, lineHeight: 1.6, textAlign: 'center', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}
        >
          {current.prompt}
        </div>
      ) : null}

      {total > 1 ? (
        <>
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              step(-1);
            }}
            title={copy.prev}
            style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', width: 40, height: 56, borderRadius: 10, border: '1px solid rgba(255,255,255,0.24)', background: 'rgba(255,255,255,0.06)', color: '#fff', cursor: 'pointer' }}
          >
            <ChevronLeft size={20} />
          </button>
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              step(1);
            }}
            title={copy.next}
            style={{ position: 'absolute', right: 14, top: '50%', transform: 'translateY(-50%)', width: 40, height: 56, borderRadius: 10, border: '1px solid rgba(255,255,255,0.24)', background: 'rgba(255,255,255,0.06)', color: '#fff', cursor: 'pointer' }}
          >
            <ChevronRight size={20} />
          </button>
        </>
      ) : null}
    </div>,
    document.body
  );
};

export default ImageLightbox;
