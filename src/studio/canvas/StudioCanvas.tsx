/**
 * 无限画布容器（P1.5 · Gemini 风格输入条）
 * 职责：tldraw 画布 + 卡片创建 + 快照保存入口。
 * 连线/选中其他卡片即作为本次生成的参考输入；语言与主题跟随 Studio 设置。
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Tldraw, Editor, createShapeId } from 'tldraw';
import 'tldraw/tldraw.css';
import '../ui/studio.css';
import { ArrowUp } from 'lucide-react';
import { StudioModel, saveDocument } from '../api/studioClient';
import { StudioCardShapeUtil } from '../cards/StudioCardShape';
import { CARD_SIZES, StudioCardKind, createCardProps } from '../cards/types';
import { cardLabel } from '../ui/i18n';
import { useStudioUi } from '../ui/theme';
import { collectLinkedInput, runCardJob } from './cardJobs';

const KINDS: StudioCardKind[] = ['chat', 'image', 'video', 'ppt', 'html'];
const DOC_KEY = 'studio-last-document-id';

interface Props {
  providerKey: string;
  model: StudioModel | null;
  initialDoc: { id: number | null; snapshot: any } | null;
  onNeedLogin: () => void;
  onStatus?: (message: string) => void;
  onSaveReady?: (save: () => void) => void;
}

const capabilityOf = (kind: StudioCardKind) =>
  kind === 'image' ? 'image' : kind === 'video' ? 'video' : 'chat';

const StudioCanvas: React.FC<Props> = ({
  providerKey,
  model,
  initialDoc,
  onNeedLogin,
  onStatus,
  onSaveReady
}) => {
  const { lang, t, p, themeMode, isDark } = useStudioUi();
  const editorRef = useRef<Editor | null>(null);
  const [ready, setReady] = useState(false);
  const [docId, setDocId] = useState<number | null>(initialDoc?.id ?? null);
  const [prompt, setPrompt] = useState('');
  const [kind, setKind] = useState<StudioCardKind>('chat');
  const [saving, setSaving] = useState(false);

  const report = (message: string) => {
    onStatus?.(message);
  };

  const handleMount = useCallback(
    (editor: Editor) => {
      editorRef.current = editor;
      const snapshot = initialDoc?.snapshot;
      if (snapshot?.version === 2 && snapshot.editor) {
        try {
          editor.loadSnapshot(snapshot.editor);
        } catch {
          onStatus?.(lang === 'en' ? 'Old snapshot could not be loaded' : '旧画布快照读取失败，已新建空白画布');
        }
      }
      setReady(true);
    },
    [initialDoc, lang, onStatus]
  );

  // 画布配色跟随 Studio 主题（亮 / 暗 / 跟随系统）
  useEffect(() => {
    if (!ready) return;
    editorRef.current?.user.updateUserPreferences({ colorScheme: themeMode });
  }, [themeMode, ready]);

  const handleSave = async () => {
    const editor = editorRef.current;
    if (!editor) return;
    setSaving(true);
    report(t('saving'));
    try {
      const result = await saveDocument({
        id: docId || undefined,
        title: `画布 ${new Date().toLocaleString()}`,
        snapshot: { version: 2, editor: editor.getSnapshot() }
      });
      setDocId(result.id);
      localStorage.setItem(DOC_KEY, String(result.id));
      report(t('saved'));
    } catch (err: any) {
      if (err?.code === 'UNAUTHORIZED') onNeedLogin();
      report(err?.message || t('saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const saveRef = useRef(handleSave);
  saveRef.current = handleSave;
  useEffect(() => {
    onSaveReady?.(() => {
      if (!saving) saveRef.current();
    });
  }, [onSaveReady, saving]);

  const createCard = () => {
    const editor = editorRef.current;
    if (!editor) return;
    const text = prompt.trim();
    const label = cardLabel(lang, kind);
    if (!text) return report(t('needPrompt'));
    if (!model) return report(t('needModel'));
    if (!model.capabilities.includes(capabilityOf(kind) as never)) {
      return report(t('noCapability'));
    }

    const size = CARD_SIZES[kind];
    const center = editor.getViewportPageBounds().center;
    const id = createShapeId();
    editor.createShape({
      id,
      type: 'studio-card',
      x: center.x - size.w / 2,
      y: center.y - size.h / 2,
      props: createCardProps(kind, text, label)
    });

    const linked = collectLinkedInput(editor, id);
    editor.select(id);
    setPrompt('');
    report(t('cardCreated', { kind: label }));

    runCardJob({ editor, shapeId: id, kind, prompt: text, providerKey, model, linked, lang })
      .then(() => report(t('taskEnded', { kind: label })))
      .catch((err) => report(err?.message || t('taskFailed')));
  };

  return (
    <div
      className={`studio-canvas relative h-full w-full overflow-hidden rounded-[24px] border ${
        isDark ? 'studio-canvas--dark bg-white/[0.03]' : 'studio-canvas--light bg-white/55'
      } ${p.outline} ${p.cardShadow}`}
      style={
        {
          '--tl-color-background': 'transparent',
          backgroundImage: isDark
            ? 'radial-gradient(120% 90% at 50% -10%, rgba(124,111,240,0.16), transparent 60%)'
            : 'radial-gradient(120% 90% at 50% -10%, rgba(66,133,244,0.10), transparent 60%)'
        } as React.CSSProperties
      }
    >
      <Tldraw shapeUtils={[StudioCardShapeUtil]} onMount={handleMount} />

      {/* 底部 Gemini 式输入条 */}
      <div className="pointer-events-none absolute inset-x-0 bottom-[84px] flex justify-center px-4">
        <div
          className={`pointer-events-auto w-[780px] max-w-full rounded-[26px] border p-2.5 transition-shadow duration-200 ${p.surface} ${p.outline} ${p.shadow} ${p.composerFocus}`}
        >
          <div className="mb-1.5 flex flex-wrap items-center gap-1.5 px-1 pt-0.5">
            {KINDS.map((item) => (
              <button
                key={item}
                onClick={() => setKind(item)}
                className={`rounded-full px-3 py-1 text-[11px] font-medium transition-all duration-200 ${
                  kind === item ? p.pillActive : p.pill
                }`}
              >
                {cardLabel(lang, item)}
              </button>
            ))}
            <span className={`ml-auto truncate text-[10px] tracking-wide ${p.textTertiary}`}>
              {model?.label || '—'}
            </span>
          </div>

          <div className="flex items-end gap-2">
            <textarea
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  createCard();
                }
              }}
              rows={2}
              placeholder={t('composerPlaceholder')}
              className={`max-h-32 min-h-[44px] flex-1 resize-none border-0 bg-transparent px-2.5 py-2 text-sm leading-relaxed outline-none ${p.text}`}
            />
            <button
              onClick={createCard}
              title={t('send')}
              aria-label={t('send')}
              className={`mb-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-all duration-200 hover:brightness-110 active:scale-95 ${p.primaryButton}`}
            >
              <ArrowUp size={18} />
            </button>
          </div>

          <div className={`mt-1 px-2.5 text-[10px] ${p.textTertiary}`}>
            {t('referenceHint')} · {t('byokNote')}
          </div>
        </div>
      </div>
    </div>
  );
};

export default StudioCanvas;
