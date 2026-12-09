/**
 * 无限画布容器（P1）
 * 职责：tldraw 画布 + 卡片创建入口 + 画布快照保存。
 * 连线/选中其他卡片即作为本次生成的参考输入；语言与主题跟随 Studio 设置。
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Tldraw, Editor, createShapeId } from 'tldraw';
import 'tldraw/tldraw.css';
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
}

const capabilityOf = (kind: StudioCardKind) =>
  kind === 'image' ? 'image' : kind === 'video' ? 'video' : 'chat';

const StudioCanvas: React.FC<Props> = ({ providerKey, model, initialDoc, onNeedLogin }) => {
  const { lang, t, p, themeMode } = useStudioUi();
  const editorRef = useRef<Editor | null>(null);
  const [ready, setReady] = useState(false);
  const [docId, setDocId] = useState<number | null>(initialDoc?.id ?? null);
  const [prompt, setPrompt] = useState('');
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);

  const handleMount = useCallback(
    (editor: Editor) => {
      editorRef.current = editor;
      const snapshot = initialDoc?.snapshot;
      if (snapshot?.version === 2 && snapshot.editor) {
        try {
          editor.loadSnapshot(snapshot.editor);
        } catch {
          setStatus(lang === 'en' ? 'Old snapshot could not be loaded' : '旧画布快照读取失败，已新建空白画布');
        }
      }
      setReady(true);
    },
    [initialDoc, lang]
  );

  // 画布配色跟随 Studio 主题（亮 / 暗 / 跟随系统）
  useEffect(() => {
    if (!ready) return;
    editorRef.current?.user.updateUserPreferences({ colorScheme: themeMode });
  }, [themeMode, ready]);

  const createCard = (kind: StudioCardKind) => {
    const editor = editorRef.current;
    if (!editor) return;
    const text = prompt.trim();
    const label = cardLabel(lang, kind);
    if (!text) return setStatus(t('needPrompt'));
    if (!model) return setStatus(t('needModel'));
    if (!model.capabilities.includes(capabilityOf(kind) as never)) {
      return setStatus(t('noCapability'));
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
    setStatus(t('cardCreated', { kind: label }));

    runCardJob({ editor, shapeId: id, kind, prompt: text, providerKey, model, linked, lang })
      .then(() => setStatus(t('taskEnded', { kind: label })))
      .catch((err) => setStatus(err?.message || t('taskFailed')));
  };

  const handleSave = async () => {
    const editor = editorRef.current;
    if (!editor) return;
    setSaving(true);
    setStatus(t('saving'));
    try {
      const result = await saveDocument({
        id: docId || undefined,
        title: `画布 ${new Date().toLocaleString()}`,
        snapshot: { version: 2, editor: editor.getSnapshot() }
      });
      setDocId(result.id);
      localStorage.setItem(DOC_KEY, String(result.id));
      setStatus(t('saved'));
    } catch (err: any) {
      if (err?.code === 'UNAUTHORIZED') onNeedLogin();
      setStatus(err?.message || t('saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={`relative h-full w-full overflow-hidden rounded-lg border ${p.border}`}>
      <Tldraw shapeUtils={[StudioCardShapeUtil]} onMount={handleMount} />

      {/* 底部创作条 */}
      <div className="pointer-events-none absolute bottom-4 left-1/2 z-20 w-[680px] max-w-[94%] -translate-x-1/2">
        <div className={`pointer-events-auto rounded-xl border p-3 shadow-2xl backdrop-blur ${p.panel} ${p.border}`}>
          <div className={`mb-2 flex items-center gap-2 text-[11px] ${p.textMuted}`}>
            <span className={`rounded px-1.5 py-0.5 ${p.chip}`}>{model?.label || '—'}</span>
            <span className="truncate">{status || t('referenceHint')}</span>
            <button
              onClick={handleSave}
              disabled={saving || !ready}
              className={`ml-auto rounded px-2 py-1 text-[11px] disabled:opacity-40 ${p.ghost}`}
            >
              {saving ? t('saving') : t('saveCanvas')}
            </button>
          </div>

          <textarea
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            rows={2}
            placeholder={t('composerPlaceholder')}
            className={`w-full resize-none rounded-md border px-3 py-2 text-xs outline-none focus:border-blue-500 ${p.input}`}
          />

          <div className="mt-2 flex flex-wrap items-center gap-2">
            {KINDS.map((kind) => (
              <button
                key={kind}
                onClick={() => createCard(kind)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium ${p.primary}`}
              >
                {cardLabel(lang, kind)}
              </button>
            ))}
            <span className={`ml-auto text-[11px] ${p.textFaint}`}>{t('byokNote')}</span>
          </div>
        </div>
      </div>
    </div>
  );
};

export default StudioCanvas;
