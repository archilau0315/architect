import React from 'react';
import { currentLang } from '../studio/ui/theme';

interface State {
  error: Error | null;
}

/** 兜底页文案（中英双语）；错误页可能渲染在 Provider 之外，故用 currentLang() */
const TEXT = {
  zh: {
    title: '界面出错了',
    desc: '这一屏渲染失败，不是你操作的问题。把下面这段信息发给小M 就能定位。',
    reload: '重新加载',
    clearAndReload: '清除画布缓存并重载'
  },
  en: {
    title: 'Something went wrong',
    desc: 'This screen failed to render, and it was not caused by you. Send the details below to support and we can trace it.',
    reload: 'Reload',
    clearAndReload: 'Clear canvas cache & reload'
  }
};

/** 防止运行时异常导致整页黑屏：显示错误信息与重载入口 */
class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[UI] 渲染失败:', error, info);
  }

  render() {
    if (this.state.error) {
      const s = TEXT[currentLang() === 'en' ? 'en' : 'zh'];
      return (
        <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#f6f7f9', padding: 24 }}>
          <div style={{ maxWidth: 640, background: '#fff', border: '1px solid #e3e6ea', borderRadius: 12, padding: 24 }}>
            <h2 style={{ margin: 0, fontSize: 18, color: '#1f2328' }}>{s.title}</h2>
            <p style={{ color: '#5b6470', fontSize: 13, lineHeight: 1.7 }}>
              {s.desc}
            </p>
            <pre style={{
              whiteSpace: 'pre-wrap', wordBreak: 'break-word', background: '#f6f7f9',
              borderRadius: 8, padding: 12, fontSize: 12, color: '#b3261e', maxHeight: 220, overflow: 'auto'
            }}>
              {String(this.state.error?.stack || this.state.error?.message || this.state.error)}
            </pre>
            <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
              <button
                onClick={() => window.location.reload()}
                style={{ height: 34, padding: '0 14px', border: 0, borderRadius: 8, background: '#0B57D0', color: '#fff', cursor: 'pointer' }}
              >
                {s.reload}
              </button>
              <button
                onClick={() => { localStorage.removeItem('studio-last-document-id'); window.location.reload(); }}
                style={{ height: 34, padding: '0 14px', border: '1px solid #d7dbe0', borderRadius: 8, background: '#fff', cursor: 'pointer' }}
              >
                {s.clearAndReload}
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default ErrorBoundary;
