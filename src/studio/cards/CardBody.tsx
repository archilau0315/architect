/**
 * 卡片内容渲染（v4）
 * 结构：标题行（类型图标 + 标题 + 状态）→ 内容区 → 底部元信息。
 * 全部使用 kb 设计令牌，亮暗共用。
 */
import React, { useState } from 'react';
import { useEditor } from 'tldraw';
import { Code2, Image as ImageIcon, Maximize2, MessageSquare, Music, Presentation, Video } from 'lucide-react';
import { cardLabel, statusLabel } from '../ui/i18n';
import { useStudioUi } from '../ui/theme';
import { StudioCardData, StudioCardKind, StudioCardProps, toCardData } from './types';
import { LIGHTBOX_EVENT, LightboxItem } from './ImageLightbox';

const KIND_ICON: Record<StudioCardKind, React.ReactNode> = {
  chat: <MessageSquare size={12} />,
  image: <ImageIcon size={12} />,
  video: <Video size={12} />,
  ppt: <Presentation size={12} />,
  html: <Code2 size={12} />,
  audio: <Music size={12} />
};

const CardBody: React.FC<{ data: StudioCardData }> = ({ data }) => {
  const { lang, t } = useStudioUi();
  const editor = useEditor();
  const [hoverImage, setHoverImage] = useState(false);
  const imageUrl =
    data.images?.[0]?.url ||
    (data.images?.[0]?.b64 ? `data:image/png;base64,${data.images[0].b64}` : '');
  const kind = (data.kind || 'chat') as StudioCardKind;

  /**
   * 收集当前页所有图片卡，按"从上到下、从左到右"排，供灯箱左右切换。
   * 灯箱本身挂到画布外层（StudioCanvas），卡片只负责发事件——画布内的按钮点击容易被
   * tldraw 的选择/拖拽逻辑吃掉，把渲染和状态放到外面最稳。
   */
  const openLightbox = () => {
    const cards = editor
      .getCurrentPageShapes()
      .filter((shape) => shape.type === 'studio-card')
      .map((shape) => {
        const item = toCardData((shape as unknown as { props: StudioCardProps }).props);
        const url = item.images?.[0]?.url || (item.images?.[0]?.b64 ? `data:image/png;base64,${item.images[0].b64}` : '');
        return { url, title: item.title, prompt: item.prompt, y: shape.y, x: shape.x };
      })
      .filter((item) => Boolean(item.url));
    cards.sort((a, b) => (Math.abs(a.y - b.y) > 60 ? a.y - b.y : a.x - b.x));
    const items: LightboxItem[] = cards.map(({ url, title, prompt }) => ({ url, title, prompt }));
    if (items.length === 0) return;
    window.dispatchEvent(
      new CustomEvent(LIGHTBOX_EVENT, {
        detail: { items, index: Math.max(items.findIndex((item) => item.url === imageUrl), 0) }
      })
    );
  };

  const dotClass =
    data.status === 'running' ? 'kb-dot kb-dot--warn' : data.status === 'failed' ? 'kb-dot kb-dot--err' : 'kb-dot kb-dot--ok';

  const card = (
    <div
      style={{
        height: '100%',
        width: '100%',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        borderRadius: 'var(--kb-r2)',
        background: 'var(--kb-surface)',
        border: '1px solid var(--kb-line)',
        color: 'var(--kb-text)',
        fontFamily: 'var(--kb-font)'
      }}
    >
      <div
        style={{
          height: 40, flex: 'none', display: 'flex', alignItems: 'center', gap: 8,
          padding: '0 12px', borderBottom: '1px solid var(--kb-line)'
        }}
      >
        <span
          style={{
            width: 20, height: 20, borderRadius: 6, display: 'grid', placeItems: 'center',
            background: 'var(--kb-accent-soft)', color: 'var(--kb-accent)', flex: 'none'
          }}
        >
          {KIND_ICON[kind]}
        </span>
        <span className="kb-label" style={{ fontSize: 12, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {data.title || cardLabel(lang, kind)}
        </span>
        <span style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 5, flex: 'none' }}>
          <i className={dotClass} />
          <span className="kb-caption" style={{ fontSize: 10.5 }}>{statusLabel(lang, data.status)}</span>
        </span>
      </div>

      <div style={{ flex: 1, minHeight: 0, padding: 12, overflow: 'hidden' }}>
        {data.prompt && kind !== 'chat' && (
          <div className="kb-caption" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
            {t('promptLabel')}：{data.prompt}
          </div>
        )}

        {kind === 'chat' && data.text && (
          <div className="kb-body" style={{ marginTop: 6, height: '100%', overflow: 'auto', fontSize: 12.5, color: 'var(--kb-text-2)' }}>
            {data.text}
          </div>
        )}

        {kind === 'image' && imageUrl && (
          <div
            onMouseEnter={() => setHoverImage(true)}
            onMouseLeave={() => setHoverImage(false)}
            onPointerDown={(event) => event.stopPropagation()}
            style={{ position: 'relative', marginTop: 8, height: 'calc(100% - 18px)', display: 'grid', placeItems: 'center', borderRadius: 8, background: 'var(--kb-surface-2)', overflow: 'hidden', cursor: 'zoom-in' }}
          >
            <img
              src={imageUrl}
              alt={data.prompt}
              onClick={openLightbox}
              style={{ maxHeight: '100%', maxWidth: '100%', objectFit: 'contain' }}
            />
            <button
              type="button"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={openLightbox}
              title={lang === 'en' ? 'View full size' : '放大查看'}
              style={{
                position: 'absolute',
                top: 6,
                right: 6,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                padding: '4px 8px',
                borderRadius: 6,
                border: '1px solid var(--kb-line)',
                background: 'var(--kb-surface)',
                color: 'var(--kb-text-2)',
                fontSize: 11,
                cursor: 'pointer',
                opacity: hoverImage ? 1 : 0,
                transition: 'opacity 120ms',
                pointerEvents: hoverImage ? 'auto' : 'none'
              }}
            >
              <Maximize2 size={11} />
              {lang === 'en' ? 'Full size' : '放大'}
            </button>
          </div>
        )}

        {kind === 'video' && data.videoUrl && (
          <video src={data.videoUrl} controls style={{ marginTop: 8, maxHeight: '100%', width: '100%', borderRadius: 8, background: 'var(--kb-surface-2)' }} />
        )}

        {kind === 'audio' && data.fileUrl && (
          <audio src={data.fileUrl} controls style={{ marginTop: 10, width: '100%' }} />
        )}

        {(kind === 'ppt' || kind === 'html') && (
          <div style={{ marginTop: 8, display: 'grid', gap: 8 }}>
            {data.text && <div className="kb-caption" style={{ display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{data.text}</div>}
            {data.fileUrl ? (
              <a
                href={data.fileUrl}
                target="_blank"
                rel="noreferrer"
                className="kb-btn kb-btn--sm kb-btn--primary"
                style={{ justifySelf: 'start', textDecoration: 'none' }}
              >
                {kind === 'ppt' ? t('downloadPpt') : t('openPage')}
              </a>
            ) : (
              data.status === 'running' && <div className="kb-caption">{t('generatingFile')}</div>
            )}
          </div>
        )}

        {data.error && (
          <div
            style={{
              marginTop: 8, padding: '6px 8px', borderRadius: 6, fontSize: 10.5, lineHeight: 1.5,
              border: '1px solid color-mix(in srgb, var(--kb-err) 35%, transparent)',
              background: 'color-mix(in srgb, var(--kb-err) 8%, transparent)',
              color: 'var(--kb-err)'
            }}
          >
            {data.error}
          </div>
        )}
      </div>

      <div
        style={{
          height: 30, flex: 'none', display: 'flex', alignItems: 'center', gap: 8,
          padding: '0 12px', borderTop: '1px solid var(--kb-line)',
          fontSize: 10.5, color: 'var(--kb-text-3)'
        }}
      >
        <span>{cardLabel(lang, kind)}</span>
        <span style={{ marginLeft: 'auto', fontVariantNumeric: 'tabular-nums' }}>{data.prompt ? `${data.prompt.length} 字` : ''}</span>
      </div>
    </div>
  );

  return card;
};

export default CardBody;
