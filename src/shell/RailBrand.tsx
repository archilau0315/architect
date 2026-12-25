/**
 * 导航栏顶部品牌位
 * 默认显示字母 K，点击可上传自定义 Logo（存浏览器本地，不上传服务器）
 */
import React, { useEffect, useRef, useState } from 'react';

export const RAIL_LOGO_KEY = 'kbit-rail-logo';

interface Props {
  lang?: 'zh' | 'en';
}

/** 品牌位文案（中英双语）；语言沿用组件已有的 lang prop */
const TEXT = {
  zh: {
    customize: '点击自定义 Logo',
    working: '处理中…',
    upload: '上传图片',
    reset: '恢复默认'
  },
  en: {
    customize: 'Click to customize logo',
    working: 'Working…',
    upload: 'Upload image',
    reset: 'Reset to K'
  }
};

/** 居中裁成正方形并压到 128×128，避免几 MB 的原图把 localStorage 占满 */
function compress(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取失败'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('不是有效的图片'));
      img.onload = () => {
        const size = 128;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('画布不可用'));
        const side = Math.min(img.width, img.height);
        ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
        resolve(canvas.toDataURL('image/png'));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

const RailBrand: React.FC<Props> = ({ lang = 'zh' }) => {
  const s = TEXT[lang === 'zh' ? 'zh' : 'en'];
  const [logo, setLogo] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      setLogo(localStorage.getItem(RAIL_LOGO_KEY));
    } catch {
      /* 隐私模式下读取失败，保持默认 */
    }
  }, []);

  // 点击空白处收起菜单
  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const pick = () => {
    setOpen(false);
    fileRef.current?.click();
  };

  const upload = async (file?: File | null) => {
    if (!file) return;
    setBusy(true);
    try {
      const dataUrl = await compress(file);
      localStorage.setItem(RAIL_LOGO_KEY, dataUrl);
      setLogo(dataUrl);
    } catch {
      /* 处理失败保持原样，用户可重试 */
    } finally {
      setBusy(false);
    }
  };

  const reset = () => {
    try {
      localStorage.removeItem(RAIL_LOGO_KEY);
    } catch {
      /* 忽略 */
    }
    setLogo(null);
    setOpen(false);
  };

  const title = s.customize;

  return (
    <div className="app-rail__brand-wrap" ref={wrapRef}>
      <button
        type="button"
        className={`app-rail__brand${logo ? ' app-rail__brand--image' : ''}`}
        title={title}
        aria-label={title}
        onClick={() => setOpen((prev) => !prev)}
      >
        {logo ? <img src={logo} alt="logo" /> : 'K'}
      </button>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(event) => {
          void upload(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
      {open && (
        <div className="app-rail__brand-menu">
          <button type="button" onClick={pick} disabled={busy}>
            {busy ? s.working : s.upload}
          </button>
          <button type="button" onClick={reset} disabled={!logo}>
            {s.reset}
          </button>
        </div>
      )}
    </div>
  );
};

export default RailBrand;
