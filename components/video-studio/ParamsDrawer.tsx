/**
 * 参数抽屉（P2）：模型规格、模式、画幅、时长与首尾帧，默认收起。
 * 所有选项由后端能力驱动，未验证的能力不展示。
 */
import React, { useEffect, useRef } from 'react';
import { Image, Trash2, X } from 'lucide-react';
import type { StudioDraft, StudioMode } from './useVideoDraft.ts';
import type { StudioStrings } from './strings.ts';

interface ParamsDrawerProps {
  open: boolean;
  onClose: () => void;
  draft: StudioDraft;
  patchDraft: (patch: Partial<StudioDraft>) => void;
  t: StudioStrings;
  videoSeconds: number[];
  aspectRatios: string[];
  modelLabel: string;
  onError: (message: string) => void;
}

const MAX_FRAME_BYTES = 4 * 1024 * 1024;

const ParamsDrawer: React.FC<ParamsDrawerProps> = ({
  open,
  onClose,
  draft,
  patchDraft,
  t,
  videoSeconds,
  aspectRatios,
  modelLabel,
  onError,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const firstInputRef = useRef<HTMLInputElement>(null);
  const lastInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const readFrame = (file: File | undefined, key: 'firstFrame' | 'lastFrame') => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onError(t.frameTypeInvalid);
      return;
    }
    if (file.size > MAX_FRAME_BYTES) {
      onError(t.frameTooLarge);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => patchDraft({ [key]: String(reader.result || '') });
    reader.readAsDataURL(file);
  };

  const switchMode = (mode: StudioMode) => patchDraft({ mode });

  if (!open) return null;

  return (
    <>
      <div className="vs-drawer-mask" onClick={onClose} aria-hidden />
      <aside className="vs-drawer" ref={panelRef} role="dialog" aria-label={t.params}>
        <header className="vs-drawer__head">
          <h3>{t.params}</h3>
          <button type="button" className="vs-icon-btn" onClick={onClose} aria-label={t.closeDrawer}>
            <X size={18} aria-hidden />
          </button>
        </header>

        <section className="vs-field">
          <span className="vs-field__label">{t.model}</span>
          <div className="vs-model">
            <span className="vs-model__name">{modelLabel}</span>
            <span className="vs-model__spec">{t.resolution} 720P</span>
          </div>
        </section>

        <section className="vs-field">
          <span className="vs-field__label">{t.modeText}</span>
          <div className="vs-segment" role="tablist" aria-label={t.modeText}>
            <button
              type="button"
              role="tab"
              aria-selected={draft.mode === 'text'}
              className={draft.mode === 'text' ? 'is-active' : ''}
              onClick={() => switchMode('text')}
            >
              {t.modeText}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={draft.mode === 'keyframe'}
              className={draft.mode === 'keyframe' ? 'is-active' : ''}
              onClick={() => switchMode('keyframe')}
            >
              {t.modeKeyframe}
            </button>
          </div>
        </section>

        {draft.mode === 'keyframe' ? (
          <section className="vs-field">
            <span className="vs-field__label">{t.modeKeyframe}</span>
            <p className="vs-field__hint">{t.keyframeHint}</p>
            <div className="vs-frames">
              <FrameSlot
                label={t.firstFrame}
                value={draft.firstFrame}
                clearLabel={t.clearFrame}
                onPick={() => firstInputRef.current?.click()}
                onClear={() => patchDraft({ firstFrame: '' })}
              />
              <FrameSlot
                label={t.lastFrame}
                value={draft.lastFrame}
                clearLabel={t.clearFrame}
                onPick={() => lastInputRef.current?.click()}
                onClear={() => patchDraft({ lastFrame: '' })}
              />
            </div>
            <input
              ref={firstInputRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(event) => {
                readFrame(event.target.files?.[0], 'firstFrame');
                event.target.value = '';
              }}
            />
            <input
              ref={lastInputRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(event) => {
                readFrame(event.target.files?.[0], 'lastFrame');
                event.target.value = '';
              }}
            />
          </section>
        ) : (
          <section className="vs-field">
            <span className="vs-field__label">{t.aspectRatio}</span>
            <div className="vs-chips">
              {aspectRatios.map((ratio) => (
                <button
                  key={ratio}
                  type="button"
                  className={draft.aspectRatio === ratio ? 'is-active' : ''}
                  aria-pressed={draft.aspectRatio === ratio}
                  onClick={() => patchDraft({ aspectRatio: ratio })}
                >
                  {ratio}
                </button>
              ))}
            </div>
          </section>
        )}

        <section className="vs-field">
          <span className="vs-field__label">{t.seconds(videoSeconds[0] || 4)}</span>
          <div className="vs-chips">
            {videoSeconds.map((second) => (
              <button
                key={second}
                type="button"
                className={draft.seconds === second ? 'is-active' : ''}
                aria-pressed={draft.seconds === second}
                onClick={() => patchDraft({ seconds: second })}
              >
                {second}s
              </button>
            ))}
          </div>
        </section>
      </aside>
    </>
  );
};

interface FrameSlotProps {
  label: string;
  value: string;
  clearLabel: string;
  onPick: () => void;
  onClear: () => void;
}

const FrameSlot: React.FC<FrameSlotProps> = ({ label, value, clearLabel, onPick, onClear }) => (
  <div className="vs-frame">
    {value ? (
      <>
        <img src={value} alt={label} />
        <button type="button" className="vs-frame__clear" onClick={onClear} aria-label={clearLabel}>
          <Trash2 size={13} aria-hidden />
        </button>
      </>
    ) : (
      <button type="button" className="vs-frame__empty" onClick={onPick}>
        <Image size={18} aria-hidden />
        <span>{label}</span>
      </button>
    )}
  </div>
);

export default ParamsDrawer;
