/**
 * 底部输入坞（P2）：提示词、附件入口、参数行、唯一生成按钮。
 */
import React, { useEffect, useRef } from 'react';
import { ImagePlus, Loader2, Sparkles } from 'lucide-react';
import type { StudioStrings } from './strings.ts';

interface PromptDockProps {
  prompt: string;
  onChangePrompt: (value: string) => void;
  metaText: string;
  quotaText: string;
  t: StudioStrings;
  canGenerate: boolean;
  busy: boolean;
  progressLabel: string | null;
  onGenerate: () => void;
  onCancel: () => void;
  onOpenParams: () => void;
  onAttach: () => void;
}

const PromptDock: React.FC<PromptDockProps> = ({
  prompt,
  onChangePrompt,
  metaText,
  quotaText,
  t,
  canGenerate,
  busy,
  progressLabel,
  onGenerate,
  onCancel,
  onOpenParams,
  onAttach,
}) => {
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  return (
    <div className="vs-dock">
      <div className="vs-dock__input">
        <button type="button" className="vs-icon-btn" onClick={onAttach} aria-label={t.attach} title={t.attach}>
          <ImagePlus size={18} aria-hidden />
        </button>
        <textarea
          ref={inputRef}
          className="vs-textarea"
          value={prompt}
          onChange={(event) => onChangePrompt(event.target.value)}
          placeholder={t.promptPlaceholder}
          rows={1}
          aria-label={t.promptPlaceholder}
        />
        {busy ? (
          <button type="button" className="vs-danger-btn" onClick={onCancel}>
            {t.cancel}
          </button>
        ) : (
          <button
            type="button"
            className="vs-primary-btn"
            onClick={onGenerate}
            disabled={!canGenerate}
            aria-disabled={!canGenerate}
          >
            {progressLabel ? <Loader2 size={16} className="vs-spin" aria-hidden /> : <Sparkles size={16} aria-hidden />}
            {progressLabel || t.generate}
          </button>
        )}
      </div>
      <div className="vs-dock__meta">
        <button type="button" className="vs-meta-btn" onClick={onOpenParams} aria-label={t.params}>
          {metaText}
        </button>
        <span className="vs-quota">{quotaText}</span>
      </div>
    </div>
  );
};

export default PromptDock;
