/**
 * 作品页：把云端生成过的图集中展示，支持点开灯箱与下载
 * 数据来自 /api/gallery/images（只读扫描 uploads/studio）
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Download, ImageOff, Loader2, RefreshCw, Trash2 } from 'lucide-react';
import { ScreenHeader } from './ScreenHeader';
import ImageLightbox from '../cards/ImageLightbox';
import { deleteGalleryImage, fetchGalleryImages, GalleryImage } from '../api/studioClient';
import { useStudioUi } from '../ui/theme';

const GalleryScreen: React.FC<{ onNotify?: (msg: string) => void }> = ({ onNotify }) => {
  const { lang, p } = useStudioUi();
  const [items, setItems] = useState<GalleryImage[]>([]);
  const [loading, setLoading] = useState(true);
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setItems(await fetchGalleryImages(200));
    } catch (err: any) {
      onNotify?.(err?.message || (lang === 'en' ? 'Load failed' : '加载失败'));
    } finally {
      setLoading(false);
    }
  }, [lang, onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  const sizeText = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  const timeText = (ms: number) => new Date(ms).toLocaleString().replace(/\//g, '-');

  const remove = async (item: GalleryImage) => {
    const ask = lang === 'en' ? `Delete this image? This cannot be undone.` : '确定删除这张图？删除后无法恢复。';
    if (!window.confirm(ask)) return;
    try {
      await deleteGalleryImage(item.name);
      setItems((prev) => prev.filter((one) => one.name !== item.name));
      onNotify?.(lang === 'en' ? 'Deleted' : '已删除');
    } catch (err: any) {
      onNotify?.(err?.message || (lang === 'en' ? 'Delete failed' : '删除失败'));
    }
  };

  return (
    <div className="h-full overflow-auto px-5 py-4">
      <ScreenHeader
        title={lang === 'en' ? 'Gallery' : '作品'}
        desc={lang === 'en' ? 'All images generated in the cloud' : '云端生成过的图片都在这里，点开可放大、可下载'}
        actions={
          <button onClick={() => void load()} className={`flex h-8 items-center gap-1.5 rounded-full px-3 kb-fs-12 ${p.container} ${p.text} ${p.hover}`}>
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            {lang === 'en' ? 'Refresh' : '刷新'}
          </button>
        }
      />

      {loading && items.length === 0 ? (
        <div className={`flex h-40 items-center justify-center gap-2 kb-fs-12 ${p.textTertiary}`}>
          <Loader2 size={15} className="animate-spin" />
          {lang === 'en' ? 'Loading…' : '加载中…'}
        </div>
      ) : items.length === 0 ? (
        <div className={`flex h-40 flex-col items-center justify-center gap-2 rounded-xl border ${p.outline} ${p.textTertiary}`}>
          <ImageOff size={22} />
          <span className="kb-fs-12">{lang === 'en' ? 'No images yet' : '还没有生成过图片'}</span>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {items.map((item, index) => (
            <div key={item.rel} className={`group overflow-hidden rounded-xl border ${p.outline} ${p.surface}`}>
              <button
                onClick={() => setOpenIndex(index)}
                className="block w-full cursor-zoom-in"
                title={lang === 'en' ? 'Click to enlarge' : '点击放大'}
              >
                <img src={item.url} alt={item.name} loading="lazy" className="aspect-[4/3] w-full object-cover transition-transform group-hover:scale-[1.02]" />
              </button>
              <div className="flex items-center gap-1 px-2 py-1.5">
                <span className={`truncate kb-fs-10 ${p.textTertiary}`}>
                  {item.legacy ? (lang === 'en' ? 'Legacy · ' : '历史 · ') : ''}
                  {timeText(item.mtime)} · {sizeText(item.size)}
                </span>
                <a
                  href={item.url}
                  download={item.name}
                  title={lang === 'en' ? 'Download' : '下载'}
                  className={`ml-auto shrink-0 rounded p-1 ${p.textSecondary} ${p.hover}`}
                  onClick={(event) => event.stopPropagation()}
                >
                  <Download size={13} />
                </a>
                <button
                  onClick={() => void remove(item)}
                  title={lang === 'en' ? 'Delete' : '删除'}
                  aria-label={lang === 'en' ? 'Delete' : '删除'}
                  className={`shrink-0 rounded p-1 ${p.textTertiary} ${p.hover} hover:text-red-400`}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {openIndex !== null && (
        <ImageLightbox
          items={items.map((item) => ({ url: item.url, title: timeText(item.mtime) }))}
          startIndex={openIndex}
          lang={lang}
          onClose={() => setOpenIndex(null)}
        />
      )}
    </div>
  );
};

export default GalleryScreen;
