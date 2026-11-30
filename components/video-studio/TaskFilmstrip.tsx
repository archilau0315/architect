/**
 * 胶片条（P2）：历史结果横向排列，点击回看，不再另开任务列表。
 */
import React, { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { StudioTask } from './useVideoTask.ts';
import type { StudioStrings } from './strings.ts';

interface TaskFilmstripProps {
  history: StudioTask[];
  activeId: string | null;
  t: StudioStrings;
  onSelect: (task: StudioTask) => void;
}

const TaskFilmstrip: React.FC<TaskFilmstripProps> = ({ history, activeId, t, onSelect }) => {
  const [collapsed, setCollapsed] = useState(false);

  if (history.length === 0) return null;

  return (
    <section className={`vs-strip${collapsed ? ' is-collapsed' : ''}`} aria-label={t.history}>
      <header className="vs-strip__head">
        <span>
          {t.history} · {history.length}
        </span>
        <button
          type="button"
          className="vs-icon-btn"
          onClick={() => setCollapsed((prev) => !prev)}
          aria-label={t.history}
          aria-expanded={!collapsed}
        >
          {collapsed ? <ChevronUp size={16} aria-hidden /> : <ChevronDown size={16} aria-hidden />}
        </button>
      </header>
      {!collapsed && (
        <div className="vs-strip__list">
          {history.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`vs-thumb${activeId === item.id ? ' is-active' : ''}`}
              onClick={() => onSelect(item)}
              title={item.prompt}
            >
              {item.url ? (
                <video src={item.url} muted playsInline preload="metadata" />
              ) : (
                <span className={`vs-thumb__placeholder is-${item.status}`}>
                  {item.status === 'failed' || item.status === 'timeout' ? '×' : '…'}
                </span>
              )}
              <span className="vs-thumb__tag">{item.seconds}s</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
};

export default TaskFilmstrip;
