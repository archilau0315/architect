/**
 * 底部对话栏（画布用）
 * 一处输入、五类产出：类型切换 + 附件上传 + 参数设置 + 发送/停止
 */
import React, { useRef, useState } from 'react';
import { ArrowUp, Code2, Image as ImageIcon, Loader2, MessageSquare, Paperclip, Presentation, Settings2, Square, Video, X } from 'lucide-react';
import { StudioModel } from '../api/studioClient';
import { StudioCardKind } from '../cards/types';
import { cardLabel } from '../ui/i18n';
import { useStudioUi } from '../ui/theme';
import {
  ASPECT_RATIOS,
  ComposerAttachment,
  ComposerSettings,
  DURATIONS,
  IMAGE_COUNTS,
  IMAGE_SIZES,
  MAX_ATTACHMENTS,
  TEMPERATURES,
  controlTier,
  prepareAttachment
} from './composer';

const KINDS: StudioCardKind[] = ['chat', 'image', 'video', 'ppt', 'html'];

/** 草图遵循强度档位文案：三档阈值与后端 promptCompiler 保持一致 */
function tierLabel(tier: 'strict' | 'balanced' | 'loose', lang: string): string {
  if (lang === 'en') return tier === 'strict' ? 'Lock shape' : tier === 'balanced' ? 'Balanced' : 'Free redraw';
  return tier === 'strict' ? '保结构' : tier === 'balanced' ? '平衡' : '可改形';
}

const KIND_ICON: Record<string, React.ReactNode> = {
  chat: <MessageSquare size={13} />,
  image: <ImageIcon size={13} />,
  video: <Video size={13} />,
  ppt: <Presentation size={13} />,
  html: <Code2 size={13} />
};

const ACCEPT = 'image/*,.pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.md,.csv,.json,.html,.xml,.yml,.yaml';

interface Props {
  kind: StudioCardKind;
  onKindChange: (kind: StudioCardKind) => void;
  prompt: string;
  onPromptChange: (value: string) => void;
  onSubmit: () => void;
  busy: boolean;
  onStop: () => void;
  model: StudioModel | null;
  attachments: ComposerAttachment[];
  onAttachmentsChange: (list: ComposerAttachment[]) => void;
  settings: ComposerSettings;
  onSettingsChange: (settings: ComposerSettings) => void;
  projectId?: number | null;
  onStatus?: (message: string) => void;
}

const ComposerBar: React.FC<Props> = ({
  kind,
  onKindChange,
  prompt,
  onPromptChange,
  onSubmit,
  busy,
  onStop,
  model,
  attachments,
  onAttachmentsChange,
  settings,
  onSettingsChange,
  projectId,
  onStatus
}) => {
  const { lang, t, p } = useStudioUi();
  const zh = lang === 'zh';
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [dragging, setDragging] = useState(false);

  const patch = (next: Partial<ComposerSettings>) => onSettingsChange({ ...settings, ...next });

  const addFiles = async (files: File[]) => {
    if (files.length === 0) return;
    const room = MAX_ATTACHMENTS - attachments.length;
    if (room <= 0) {
      onStatus?.(t('attachLimit', { n: MAX_ATTACHMENTS }));
      return;
    }
    const picked = files.slice(0, room);
    // 先占位成"上传中"，拿到结果再逐个替换，避免用户等待时看不到反馈
    const placeholders: ComposerAttachment[] = picked.map((file) => ({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: file.name || (zh ? '未命名' : 'Untitled'),
      kind: 'text',
      size: file.size || 0,
      state: 'uploading'
    }));
    let current = [...attachments, ...placeholders];
    onAttachmentsChange(current);

    for (let index = 0; index < picked.length; index += 1) {
      const target = placeholders[index];
      const result = await prepareAttachment(picked[index], projectId);
      current = current.map((item) => (item.id === target.id ? { ...result, id: target.id } : item));
      onAttachmentsChange(current);
      if (result.state === 'error') onStatus?.(`${result.name}${zh ? '：' : ': '}${result.error}`);
    }
  };

  const removeAttachment = (id: string) => {
    onAttachmentsChange(attachments.filter((item) => item.id !== id));
  };

  const pick = () => fileRef.current?.click();

  const canSend = !busy && (prompt.trim().length > 0 || attachments.length > 0);

  const send = () => {
    if (!canSend) return;
    onSubmit();
  };

  const chipClass = (active: boolean) =>
    `flex h-7 items-center gap-1.5 rounded-full px-2.5 kb-fs-11 transition-colors ${
      active ? p.tonal : `${p.textTertiary} ${p.hover}`
    }`;

  return (
    <div
      className={`pointer-events-auto w-[760px] max-w-full rounded-[18px] border p-2 ${p.surface} ${p.outline} ${p.shadow} ${
        dragging ? p.tonal : p.composerFocus
      }`}
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        void addFiles(Array.from(event.dataTransfer?.files || []));
      }}
    >
      {/* 类型切换 + 当前模型 */}
      <div className="flex items-center gap-1 px-1 pb-1 pt-0.5">
        {KINDS.map((item) => (
          <button key={item} onClick={() => onKindChange(item)} className={chipClass(kind === item)}>
            {KIND_ICON[item]}
            {cardLabel(lang, item)}
          </button>
        ))}
        <span className={`ml-auto truncate pl-2 kb-fs-10 tracking-wide ${p.textTertiary}`}>
          {model?.label || '—'}
        </span>
      </div>

      {/* 附件区 */}
      {attachments.length > 0 && (
        <div className="flex flex-wrap gap-1.5 px-1 pb-1.5">
          {attachments.map((item) => (
            <div
              key={item.id}
              className={`group flex max-w-[180px] items-center gap-1.5 rounded-lg border px-1.5 py-1 ${p.outline} ${p.container}`}
              title={item.error || item.name}
            >
              {item.kind === 'image' && item.url ? (
                <img src={item.url} alt={item.name} className="h-6 w-6 rounded object-cover" />
              ) : item.state === 'uploading' ? (
                <Loader2 size={13} className="animate-spin opacity-70" />
              ) : (
                <Paperclip size={13} className="opacity-70" />
              )}
              <span className={`truncate kb-fs-10 ${item.state === 'error' ? p.danger : p.textSecondary}`}>
                {item.name}
                {item.kind === 'doc' && item.state === 'ready' ? ` · ${t('attachDocTag')}` : ''}
              </span>
              <button
                onClick={() => removeAttachment(item.id)}
                title={t('remove')}
                className={`shrink-0 rounded p-0.5 opacity-0 transition-opacity group-hover:opacity-100 ${p.hover}`}
              >
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* 输入 + 操作 */}
      <div className="flex items-end gap-2">
        <input
          ref={fileRef}
          type="file"
          multiple
          accept={ACCEPT}
          className="hidden"
          onChange={(event) => {
            void addFiles(Array.from(event.target.files || []));
            event.target.value = '';
          }}
        />
        <button
          onClick={pick}
          title={t('attach')}
          aria-label={t('attach')}
          className={`mb-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${p.textTertiary} ${p.hover}`}
        >
          <Paperclip size={16} />
        </button>

        <textarea
          value={prompt}
          onChange={(event) => onPromptChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              send();
            }
          }}
          onPaste={(event) => {
            const files = Array.from(event.clipboardData?.files || []);
            if (files.length > 0) {
              event.preventDefault();
              void addFiles(files);
            }
          }}
          rows={2}
          placeholder={t('composerPlaceholder')}
          className={`max-h-32 min-h-[46px] flex-1 resize-none border-0 bg-transparent px-2 py-1.5 kb-fs-14 leading-relaxed outline-none ${p.text}`}
        />

        <button
          onClick={() => setPanelOpen((open) => !open)}
          title={t('settings')}
          aria-label={t('settings')}
          className={`mb-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
            panelOpen ? p.tonal : `${p.textTertiary} ${p.hover}`
          }`}
        >
          <Settings2 size={16} />
        </button>

        <button
          onClick={busy ? onStop : send}
          disabled={!busy && !canSend}
          title={busy ? t('stop') : t('send')}
          aria-label={busy ? t('stop') : t('send')}
          className={`mb-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
            busy ? `${p.container} ${p.text}` : p.primaryButton
          } ${!busy && !canSend ? 'opacity-40' : ''}`}
        >
          {busy ? <Square size={14} /> : <ArrowUp size={17} />}
        </button>
      </div>

      {/* 参数面板 */}
      {panelOpen && (
        <div className={`mt-1.5 rounded-xl border p-2.5 ${p.outline} ${p.container}`}>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {kind === 'image' && (
              <>
                <Group label={t('imageSize')}>
                  {IMAGE_SIZES.map((size) => (
                    <Pill key={size} active={settings.size === size} onClick={() => patch({ size })} label={size === 'auto' ? (lang === 'en' ? 'Match sketch' : '跟随底图') : size} />
                  ))}
                </Group>
                <Group label={t('imageCount')}>
                  {IMAGE_COUNTS.map((n) => (
                    <Pill key={n} active={settings.n === n} onClick={() => patch({ n })} label={String(n)} />
                  ))}
                </Group>
                {/* 有底图时才生效：调低锁轮廓，调高允许改形 */}
                <div className="flex w-full items-center gap-2">
                  <span className="shrink-0 kb-fs-11 opacity-70">{lang === 'en' ? 'Sketch fidelity' : '草图遵循'}</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={settings.controlStrength}
                    onChange={(e) => patch({ controlStrength: Number(e.target.value) })}
                    className="h-1 flex-1 cursor-pointer accent-current"
                    aria-label={lang === 'en' ? 'Sketch fidelity' : '草图遵循强度'}
                  />
                  <span className="w-28 shrink-0 kb-fs-11 tabular-nums opacity-70">
                    {tierLabel(controlTier(settings.controlStrength), lang)} · {settings.controlStrength}
                  </span>
                </div>
              </>
            )}

            {kind === 'video' && (
              <>
                <Group label={t('aspectRatio')}>
                  {ASPECT_RATIOS.map((ratio) => (
                    <Pill key={ratio} active={settings.aspectRatio === ratio} onClick={() => patch({ aspectRatio: ratio })} label={ratio} />
                  ))}
                </Group>
                <Group label={t('duration')}>
                  {DURATIONS.map((seconds) => (
                    <Pill
                      key={seconds}
                      active={settings.durationSeconds === seconds}
                      onClick={() => patch({ durationSeconds: seconds })}
                      label={`${seconds}s`}
                    />
                  ))}
                </Group>
              </>
            )}

            {kind !== 'image' && kind !== 'video' && (
              <Group label={t('temperature')}>
                {TEMPERATURES.map((value) => (
                  <Pill key={value} active={settings.temperature === value} onClick={() => patch({ temperature: value })} label={String(value)} />
                ))}
              </Group>
            )}

            <button
              onClick={() => patch({ useKnowledge: !settings.useKnowledge })}
              className={`flex h-7 items-center gap-1.5 rounded-full px-2.5 kb-fs-11 ${
                settings.useKnowledge ? p.tonal : `${p.textTertiary} ${p.hover}`
              }`}
            >
              {t('useKnowledge')}
            </button>
          </div>
          <div className={`mt-1.5 kb-fs-10 ${p.textTertiary}`}>{t('attachHint')}</div>
        </div>
      )}

      <div className={`px-2 pb-0.5 pt-1 kb-fs-10 ${p.textTertiary}`}>
        {t('referenceHint')} · {t('byokNote')}
      </div>
    </div>
  );
};

const Group: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => {
  const { p } = useStudioUi();
  return (
    <div className="flex items-center gap-1">
      <span className={`kb-fs-10 ${p.textTertiary}`}>{label}</span>
      {children}
    </div>
  );
};

const Pill: React.FC<{ active: boolean; onClick: () => void; label: string }> = ({ active, onClick, label }) => {
  const { p } = useStudioUi();
  return (
    <button
      onClick={onClick}
      className={`h-6 rounded-md px-2 kb-fs-10 transition-colors ${active ? p.pillActive : `${p.pill} ${p.hover}`}`}
    >
      {label}
    </button>
  );
};

export default ComposerBar;
