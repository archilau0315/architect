
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.tsx';
import { Provider } from 'react-redux';
// [构建修复] 全局样式从独立文件导入，解决 Vite 6 内联 CSS 构建失败问题
import './src/styles/global.css';
import { store } from './src/store';
import './index.css';
// 令牌层：全站唯一色值来源，skin.css 的映射目标，必须早于皮肤层全局加载
import './src/ui/tokens.css';
// v4 皮肤层：统一调色板，必须排在 index.css 之后，保证覆盖生效
import './src/styles/skin.css';
import ErrorBoundary from './src/ui/ErrorBoundary';

// Studio（含 tldraw 画布）体积较大，按需加载，避免拖慢旧界面首屏
const StudioApp = React.lazy(() => import('./src/studio/StudioApp.tsx'));
// 设计系统预览页（#/kit），同样按需加载
const KitPage = React.lazy(() => import('./src/kit/KitPage.tsx'));

const checkAdminResetPassword = () => {
  const pathname = window.location.pathname;
  const search = window.location.search;
  
  if (pathname === '/admin/reset-password' || pathname === '/admin/reset-password.html') {
    // [修复] 增加端口 3000 判定（注：dev 跳转到本机后端 3001 的 admin 静态页，需本机运行后端）
    const apiDomain = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1' || window.location.port === '3000'
      ? 'http://localhost:3001'
      : 'https://api.kbitai.com.cn';
    
    const redirectUrl = `${apiDomain}/admin/reset-password.html${search}`;
    window.location.href = redirectUrl;
    return true;
  }
  return false;
};

if (checkAdminResetPassword()) {
  console.log('Redirecting to admin reset password page');
} else {
  const rootElement = document.getElementById('root');
  if (!rootElement) {
    throw new Error("Could not find root element to mount to");
  }

  const root = ReactDOM.createRoot(rootElement);
  // 默认进入经典版；数字工作室保留在 #/studio（或 ?studio=1）
  const isStudioRoute =
    window.location.hash.startsWith('#/studio') ||
    new URLSearchParams(window.location.search).get('studio') === '1';
  // 设计系统预览：#/kit
  const isKitRoute = window.location.hash.startsWith('#/kit');

  root.render(
    <Provider store={store}>
      <ErrorBoundary>
      {isKitRoute ? (
        <React.Suspense fallback={<div style={{ padding: 24, fontFamily: 'sans-serif' }}>加载设计系统…</div>}>
          <KitPage />
        </React.Suspense>
      ) : isStudioRoute ? (
        <React.Suspense
          fallback={
            <div style={{ padding: 24, fontFamily: 'sans-serif', color: '#e4e4e7', background: '#09090b', height: '100vh' }}>
              正在加载数字工作室…
            </div>
          }
        >
          <StudioApp />
        </React.Suspense>
      ) : (
        <App />
      )}
      </ErrorBoundary>
    </Provider>
  );
}
