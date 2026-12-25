/**
 * 图片灯箱（v2）
 * 用途：画布上的图片卡太小看不清，点开后全屏查看；并支持在图上框选区域做「局部重绘」。
 * 实现：portal 到 body，绕开 tldraw 画布的缩放/裁剪；只读展示 + 框选，数据写入由调用方负责。
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Crop, Download, X } from 'lucide-react';

export type LightboxItem = { url: string; title?: string; prompt?: string };
export type RedrawRequest = { url: string; region: { x: number; y: number; w: number; h: number }; prompt: string };

/** 卡片内只发事件，灯箱统一挂在画布外层渲染（避开 tldraw 的事件与层级干扰） */
export const LIGHTBOX_EVENT = 'studio:lightbox';
export type LightboxRequest = { items: LightboxItem[]; index: number };

type Props = {
  items: LightboxItem[];
  startIndex: number;
  lang: string;
  onClose: () => void;
  /** 传入后启用框选局部重绘：调用方负责建卡片与提交任务 */
  onRedraw?: (payload: RedrawRequest) => Promise<void> | void;
};

const TEXT = {
  zh: {
    close: '关闭',
    prev: '上一张',
    next: '下一张',
    download: '下载原图',
    crop: '局部重绘',
    hint: '在图上拖拽框出要改的区域',
    promptHint: '这一块要怎么改？例如：换成石材幕墙，保留原有开窗',
    submit: '开始重绘',
    reset: '重选区域',
    cancel: '取消',
    needPrompt: '请先写清楚这一块要怎么改',
    failed: '重绘提交失败'
  },
  en: {
    close: 'Close',
    prev: 'Previous',
    next: 'Next',
    download: 'Download',
    crop: 'Edit region',
    hint: 'Drag a box over the area to change',
    promptHint: 'What should change here? e.g. stone cladding, keep the openings',
    submit: 'Redraw',
    reset: 'Reselect',
    cancel: 'Cancel',
    needPrompt: 'Please describe the change first',
    failed: 'Could not submit the redraw'
  }
};

const MIN_REGION = 0.02;

const ImageLightbox: React.FC<Props> = ({ items, startIndex, lang, onClose, onRedraw }) => {
  const [index, setIndex] = useState(() => Math.min(Math.max(startIndex, 0), Math.max(items.length - 1, 0)));
  const [cropping, setCropping] = useState(false);
  const [rect, setRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);

  const copy = lang === 'en' ? TEXT.en : TEXT.zh;
  const total = items.length;
  const current = items[index];

  const step = useCallback(
    (delta: number) => {
      if (total < 2 || cropping) return;
      setIndex((prev) => (prev + delta + total) % total);
      setRect(null);
      setText('');
      setError('');
    },
    [total, cropping]
  );

  // 切换图片时清掉上一张的框
  useEffect(() => {
    setRect(null);
    setText('');
    setError('');
  }, [index]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (cropping) {
          setCropping(false);
          setRect(null);
          return;
        }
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
  }, [onClose, step, cropping]);

  // 拖拽：按下在图上，移动/抬起在窗口上，拖出图片边界也能收尾
  useEffect(() => {
    if (!drag) return;
    const move = (event: PointerEvent) => {
      const box = boxRef.current?.getBoundingClientRect();
      if (!box) return;
      const x = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
      const y = Math.min(1, Math.max(0, (event.clientY - box.top) / box.height));
      setDrag((prev) => (prev ? { ...prev, x1: x, y1: y } : prev));
    };
    const up = () => {
      setDrag((prev) => {
        if (prev) {
          const x = Math.min(prev.x0, prev.x1);
          const y = Math.min(prev.y0, prev.y1);
          const w = Math.abs(prev.x1 - prev.x0);
          const h = Math.abs(prev.y1 - prev.y0);
          if (w >= MIN_REGION && h >= MIN_REGION) setRect({ x, y, w, h });
        }
        return null;
      });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, [drag]);

  const submit = async () => {
    if (!rect || !current || !onRedraw) return;
    if (!text.trim()) {
      setError(copy.needPrompt);
      return;
    }
    setSending(true);
    setError('');
    try {
      await onRedraw({ url: current.url, region: rect, prompt: text.trim() });
      onClose();
    } catch (err: any) {
      setError(err?.message || copy.failed);
      setSending(false);
    }
  };

  if (!current) return null;

  const active = drag
    ? {
        x: Math.min(drag.x0, drag.x1),
        y: Math.min(drag.y0, drag.y1),
        w: Math.abs(drag.x1 - drag.x0),
        h: Math.abs(drag.y1 - drag.y0)
      }
    : rect;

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
      {/* 顶部：标题 + 局部重绘 + 下载 + 关闭 */}
      <div
        onClick={(event) => event.stopPropagation()}
        style={{ position: 'absolute', top: 14, left: 0, right: 0, display: 'flex', alignItems: 'center', gap: 10, padding: '0 18px' }}
      >
        <span style={{ color: '#fff', fontSize: 13, opacity: 0.9 }}>
          {current.title || (lang === 'en' ? 'Image' : '图片')}
          {total > 1 ? ` · ${index + 1} / ${total}` : ''}
        </span>
        <span style={{ flex: 1 }} />
        {onRedraw ? (
          <button
            type="button"
            data-studio-crop={cropping ? 'on' : 'off'}
            onClick={() => {
              setCropping((prev) => !prev);
              setRect(null);
              setError('');
            }}
            title={copy.crop}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 10px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.28)', background: cropping ? 'rgba(255,255,255,0.16)' : 'transparent', color: '#fff', fontSize: 12.5, cursor: 'pointer' }}
          >
            <Crop size={14} />
            {copy.crop}
          </button>
        ) : null}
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

      <div
        ref={boxRef}
        onPointerDown={(event) => {
          if (!cropping) return;
          event.stopPropagation();
          const box = boxRef.current?.getBoundingClientRect();
          if (!box) return;
          const x = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
          const y = Math.min(1, Math.max(0, (event.clientY - box.top) / box.height));
          setRect(null);
          setDrag({ x0: x, y0: y, x1: x, y1: y });
        }}
        onClick={(event) => event.stopPropagation()}
        style={{ position: 'relative', display: 'inline-block', lineHeight: 0, cursor: cropping ? 'crosshair' : 'default', borderRadius: 6, boxShadow: '0 18px 60px rgba(0,0,0,0.55)', touchAction: 'none' }}
      >
        <img
          src={current.url}
          alt={current.title || ''}
          draggable={false}
          style={{ maxWidth: '100%', maxHeight: '78vh', objectFit: 'contain', borderRadius: 6, display: 'block', userSelect: 'none' }}
        />
        {active && active.w > 0 && active.h > 0 ? (
          <div
            style={{
              position: 'absolute',
              left: `${active.x * 100}%`,
              top: `${active.y * 100}%`,
              width: `${active.w * 100}%`,
              height: `${active.h * 100}%`,
              border: '2px solid #e0463c',
              boxShadow: '0 0 0 9999px rgba(0,0,0,0.28)',
              pointerEvents: 'none'
            }}
          />
        ) : null}
      </div>

      {/* 框选提示 / 填写要求 */}
      {cropping ? (
        <div
          onClick={(event) => event.stopPropagation()}
          style={{ width: 'min(760px, 92vw)', display: 'flex', flexDirection: 'column', gap: 8 }}
        >
          {!rect ? (
            <div style={{ color: 'rgba(255,255,255,0.72)', fontSize: 12.5, textAlign: 'center' }}>{copy.hint}</div>
          ) : null}
          {rect ? (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input
                autoFocus
                value={text}
                onChange={(event) => {
                  setText(event.target.value);
                  setError('');
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') submit();
                }}
                placeholder={copy.promptHint}
                style={{ flex: 1, height: 38, padding: '0 12px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.28)', background: 'rgba(255,255,255,0.06)', color: '#fff', fontSize: 13, outline: 'none' }}
              />
              <button
                type="button"
                onClick={submit}
                disabled={sending}
                style={{ height: 38, padding: '0 14px', borderRadius: 8, border: '1px solid #e0463c', background: sending ? 'rgba(224,70,60,0.4)' : '#e0463c', color: '#fff', fontSize: 13, cursor: sending ? 'default' : 'pointer' }}
              >
                {copy.submit}
              </button>
              <button
                type="button"
                onClick={() => {
                  setRect(null);
                  setText('');
                  setError('');
                }}
                style={{ height: 38, padding: '0 12px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.28)', background: 'transparent', color: '#fff', fontSize: 13, cursor: 'pointer' }}
              >
                {copy.reset}
              </button>
            </div>
          ) : null}
          {error ? <div style={{ color: '#ff8a80', fontSize: 12.5 }}>{error}</div> : null}
        </div>
      ) : current.prompt ? (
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
