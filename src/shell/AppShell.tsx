import React from 'react';
import { ChevronsLeft, ChevronsRight, X } from 'lucide-react';
import IconButton from '../ui/IconButton';
import { useLang } from '../studio/ui/theme';
import './shell.css';
import '../ui/tokens.css';

/** 壳文案（中英双语）；壳可能渲染在 Provider 之外，用 useLang() 统一订阅 */
const TEXT = {
  zh: {
    mainNav: '主导航',
    railCollapse: '收起导航',
    railExpand: '展开导航',
    inspector: '检查器',
    closeInspector: '关闭检查器'
  },
  en: {
    mainNav: 'Main navigation',
    railCollapse: 'Collapse navigation',
    railExpand: 'Expand navigation',
    inspector: 'Inspector',
    closeInspector: 'Close inspector'
  }
};

export interface ShellNavItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  badge?: React.ReactNode;
  onClick?: () => void;
}

export interface AppShellProps {
  theme: 'light' | 'dark';
  nav: ShellNavItem[];
  activeNav: string;
  railFooter?: React.ReactNode;
  /** 左侧导航是否展开成带文字的列表 */
  railExpanded?: boolean;
  onToggleRail?: () => void;
  brandLabel?: string;
  /** 自定义品牌位（如可上传 Logo），传入后取代默认的字母方块 */
  railBrand?: React.ReactNode;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  center?: React.ReactNode;
  actions?: React.ReactNode;
  inspector?: React.ReactNode;
  inspectorOpen?: boolean;
  inspectorTitle?: string;
  onCloseInspector?: () => void;
  /** 可选左侧栏（经典版会话树等），宽 240 */
  sidebar?: React.ReactNode;
  dock?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

/**
 * 统一应用壳：Rail / Topbar / 主内容 / Inspector / Dock。
 * 只负责布局与层级，业务内容全部通过插槽传入。
 */
export const AppShell: React.FC<AppShellProps> = ({
  theme,
  nav,
  activeNav,
  railFooter,
  railExpanded,
  onToggleRail,
  brandLabel = 'K',
  railBrand,
  title,
  subtitle,
  center,
  actions,
  inspector,
  inspectorOpen,
  inspectorTitle,
  onCloseInspector,
  sidebar,
  dock,
  className = '',
  children
}) => {
  const s = TEXT[useLang()];
  return (
    <div
      className={`app-shell kb-root${railExpanded ? ' app-shell--rail-expanded' : ''} ${className}`}
      data-theme={theme}
      style={{ background: 'var(--kb-bg)' }}
    >
      <aside className="app-rail" aria-label={s.mainNav}>
        {railBrand ?? <div className="app-rail__brand">{brandLabel}</div>}
        {onToggleRail && (
          <button
            className="app-rail__item app-rail__item--toggle"
            onClick={onToggleRail}
            title={railExpanded ? s.railCollapse : s.railExpand}
            aria-label={railExpanded ? s.railCollapse : s.railExpand}
            aria-expanded={Boolean(railExpanded)}
          >
            {railExpanded ? <ChevronsLeft size={16} /> : <ChevronsRight size={16} />}
            <span className="app-rail__label">{s.railCollapse}</span>
          </button>
        )}
        {nav.map((item) => (
          <button
            key={item.id}
            onClick={item.onClick}
            title={item.label}
            aria-label={item.label}
            aria-pressed={activeNav === item.id}
            className={`app-rail__item${activeNav === item.id ? ' app-rail__item--active' : ''}`}
          >
            {item.icon}
            <span className="app-rail__label">{item.label}</span>
            {item.badge}
          </button>
        ))}
        <div className="app-rail__spacer" />
        {railFooter}
      </aside>

      {sidebar && <aside className="app-sidebar">{sidebar}</aside>}

      <div className="app-main">
        <header className="app-topbar">
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, minWidth: 0 }}>
            <span className="app-topbar__title">{title}</span>
            {subtitle && <span className="app-topbar__sub">{subtitle}</span>}
          </div>
          {center && <div className="app-topbar__center">{center}</div>}
          <div className="app-topbar__actions">{actions}</div>
        </header>

        <div className="app-body" style={{ position: 'relative' }}>
          <div className="app-content">{children}</div>

          {inspector && inspectorOpen && (
            <aside className="app-inspector" aria-label={inspectorTitle || s.inspector}>
              <div className="app-inspector__head">
                <span style={{ fontSize: 13, fontWeight: 600 }}>{inspectorTitle}</span>
                {onCloseInspector && (
                  <IconButton
                    className="ml-auto"
                    onClick={onCloseInspector}
                    label={s.closeInspector}
                  >
                    <X size={16} />
                  </IconButton>
                )}
              </div>
              <div className="app-inspector__body">{inspector}</div>
            </aside>
          )}
        </div>

        {dock && <footer className="app-dock">{dock}</footer>}
      </div>
    </div>
  );
};

export default AppShell;
