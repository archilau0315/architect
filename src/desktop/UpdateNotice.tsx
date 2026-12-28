/**
 * 桌面客户端版本提示：启动后向主进程问一次最新版本，发现更新就弹窗引导下载。
 * 网页版不渲染。用户点「以后再说」后，同一版本不再重复打扰。
 */
import React, { useEffect, useState } from 'react';
import { desktop } from './bridge';
import Dialog from '../ui/Dialog';
import Button from '../ui/Button';
import { useLang } from '../studio/ui/theme';

const SKIP_KEY = 'kbit-update-skipped';

type UpdateState = { latest: string; notes?: string; downloadUrl?: string };

const COPY = {
  zh: {
    title: '发现新版本',
    body: (latest: string, current: string) => `最新版本 ${latest}，你当前是 ${current}。`,
    download: '去下载',
    later: '以后再说'
  },
  en: {
    title: 'Update available',
    body: (latest: string, current: string) => `Version ${latest} is available. You are on ${current}.`,
    download: 'Download',
    later: 'Later'
  }
};

export const UpdateNotice: React.FC = () => {
  const lang = useLang();
  const copy = COPY[lang === 'en' ? 'en' : 'zh'];
  const [state, setState] = useState<UpdateState | null>(null);
  const [current, setCurrent] = useState('');

  useEffect(() => {
    const api = desktop();
    if (!api?.checkUpdate) return;
    let cancelled = false;
    (async () => {
      try {
        const info = await api.checkUpdate();
        if (cancelled || !info?.hasUpdate) return;
        if (localStorage.getItem(SKIP_KEY) === info.latest) return;
        setCurrent(info.current);
        setState({ latest: info.latest, notes: info.notes, downloadUrl: info.downloadUrl });
      } catch {
        /* 检查失败静默忽略，不影响使用 */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!state) return null;

  const close = () => {
    localStorage.setItem(SKIP_KEY, state.latest);
    setState(null);
  };

  const goDownload = () => {
    const api = desktop();
    if (state.downloadUrl) void api?.openExternal(state.downloadUrl);
    close();
  };

  return (
    <Dialog
      open
      title={copy.title}
      onClose={close}
      footer={
        <>
          <Button variant="ghost" onClick={close}>{copy.later}</Button>
          <Button onClick={goDownload}>{copy.download}</Button>
        </>
      }
    >
      <div style={{ fontSize: 13, lineHeight: 1.7 }}>
        <p style={{ margin: 0 }}>{copy.body(state.latest, current)}</p>
        {state.notes && (
          <p style={{ margin: '8px 0 0', color: 'var(--kb-text-2)', whiteSpace: 'pre-wrap', maxHeight: 160, overflow: 'auto' }}>
            {state.notes}
          </p>
        )}
      </div>
    </Dialog>
  );
};

export default UpdateNotice;
