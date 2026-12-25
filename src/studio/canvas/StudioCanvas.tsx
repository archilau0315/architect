/**
 * 无限画布容器（v3 · 深色专业工具风）
 * 职责：tldraw 画布 + 卡片创建 + 快照保存入口。
 * 连线/选中其他卡片即作为本次生成的参考输入；语言与主题跟随 Studio 设置。
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Tldraw, Editor, createShapeId } from 'tldraw';
import 'tldraw/tldraw.css';
import '../ui/studio.css';
import { StudioModel, saveDocument, fetchProjectMedia, fetchProject, generateMedia, fetchProjectIgnored, ignoreProjectMedia, cancelJob, getJob, fetchVariants, VariantGroup } from '../api/studioClient';
import { StudioCardShapeUtil } from '../cards/StudioCardShape';
import { CARD_SIZES, StudioCardKind, StudioCardProps, createCardProps, toCardData } from '../cards/types';
import { cardLabel } from '../ui/i18n';
import { useStudioUi } from '../ui/theme';
import { collectLinkedInput, runCardJob, runRedrawJob } from './cardJobs';
import { rerunImageShape } from './mediaRerun';
import ComposerBar from './ComposerBar';
import ImageLightbox, { LIGHTBOX_EVENT, LightboxRequest, RedrawRequest } from '../cards/ImageLightbox';
import CompareOverlay, { COMPARE_EVENT, VARIANT_EVENT, CompareRequest, VariantRequest } from '../cards/CompareOverlay';
import { ComposerAttachment, ComposerSettings, loadSettings, saveSettings } from './composer';

type SlashTitle = { zh: string; en: string };

const SLASH_MEDIA: Array<{ prefix: string; operation: string; title: SlashTitle }> = [
  { prefix: '/鸟瞰', operation: 'masterplan-birdseye', title: { zh: '总平转鸟瞰', en: 'Masterplan bird’s-eye' } },
  { prefix: '/上色', operation: 'masterplan-color', title: { zh: '总平上色', en: 'Masterplan color' } },
  { prefix: '/高清', operation: 'upscale', title: { zh: '高清增强', en: 'Upscale' } },
  { prefix: '/草图', operation: 'sketch-to-render', title: { zh: '草图转效果图', en: 'Sketch to render' } },
  { prefix: '/线稿', operation: 'line-art-color', title: { zh: '线稿上色', en: 'Line-art color' } },
  { prefix: '/改造', operation: 'photo-renovation', title: { zh: '照片改造', en: 'Photo renovation' } },
  { prefix: '/生成', operation: 'text-to-image', title: { zh: '文生图', en: 'Text to image' } }
];

const parseMediaSlash = (text: string) => {
  const hit = SLASH_MEDIA.find((item) => text.startsWith(item.prefix));
  return hit ? { ...hit, prompt: text.slice(hit.prefix.length).trim() } : null;
};
const DOC_KEY = 'studio-last-document-id';

// tldraw 官方中文语言包缺 action.toggle-tooltips 两条词条，会周期性打印缺词条警告；
// 这里改用自托管补全版（public/tldraw-zh-cn.json），顺带去掉对 tldraw 海外 CDN 的依赖
const ASSET_URLS = {
  translations: { 'zh-cn': '/public/tldraw-zh-cn.json' }
};

const UI_OVERRIDES = {
  translations: {
    'zh-cn': {
      'action.toggle-tooltips': '切换提示显示',
      'action.toggle-tooltips.menu': '显示提示'
    }
  }
};

const TEXT = {
  zh: {
    cancelFailed: '取消失败',
    canvasTitle: '画布',
    unknownError: '未知错误',
    genFailed: '生成失败',
    compareFailed: '对比数据加载失败',
    rerun: '重跑图片',
    rerunFailed: '重跑失败图片'
  },
  en: {
    cancelFailed: 'Cancel failed',
    canvasTitle: 'Canvas',
    unknownError: 'Unknown error',
    genFailed: 'Generation failed',
    compareFailed: 'Failed to load comparison',
    rerun: 'Rerunning image',
    rerunFailed: 'Rerunning failed image'
  }
};

interface Props {
  providerKey: string;
  model: StudioModel | null;
  projectId?: number | null;
  initialDoc: { id: number | null; snapshot: any } | null;
  onNeedLogin: () => void;
  onStatus?: (message: string) => void;
  onSaveReady?: (save: () => void) => void;
  onActionsReady?: (actions: {
    rerunSelected: () => Promise<boolean>;
    deleteSelected: () => boolean;
    rerunAllImages: () => Promise<number>;
    rerunFailedImages: () => Promise<number>;
    attachSelectedRef: (ref: { type: 'job' | 'task' | 'deliverable' | 'task_run'; id: string } | null) => boolean;
  }) => void;
  /** 选中卡片变化时上报，供右侧检查器显示属性 */
  onSelectionChange?: (card: import('../cards/types').StudioCardData | null) => void;
}

const capabilityOf = (kind: StudioCardKind) =>
  kind === 'image' ? 'image' : kind === 'video' ? 'video' : 'chat';

/** 变体对比浮层的状态：groupId 为空表示还没解析出变体组 */
type CompareState = {
  groupId: string;
  baselineId: string;
  group: VariantGroup | null;
  loading: boolean;
  error: { code?: string; message: string } | null;
};

const StudioCanvas: React.FC<Props> = ({
  providerKey,
  model,
  projectId,
  initialDoc,
  onNeedLogin,
  onStatus,
  onSaveReady,
  onActionsReady,
  onSelectionChange
}) => {
  const { lang, t, p, themeMode } = useStudioUi();
  const zh = lang === 'zh';
  const s = TEXT[zh ? 'zh' : 'en'];
  const editorRef = useRef<Editor | null>(null);
  const [ready, setReady] = useState(false);
  const [docId, setDocId] = useState<number | null>(initialDoc?.id ?? null);
  const docIdRef = useRef<number | null>(docId);
  docIdRef.current = docId;
  const [prompt, setPrompt] = useState('');
  const [kind, setKind] = useState<StudioCardKind>('chat');
  const [attachments, setAttachments] = useState<ComposerAttachment[]>([]);
  const [settings, setSettings] = useState<ComposerSettings>(loadSettings);
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // 发送失败的原因必须肉眼可见：little toast 贴在输入条上方
  const [notice, setNotice] = useState('');
  // 图片灯箱：卡片发事件，这里统一渲染
  const [lightbox, setLightbox] = useState<LightboxRequest | null>(null);
  // 变体对比浮层：同上，数据也在这里拉
  const [compare, setCompare] = useState<CompareState | null>(null);

  const patchSettings = (next: ComposerSettings) => {
    setSettings(next);
    saveSettings(next);
  };

  const stopCurrent = async () => {
    if (!busyJobId) return;
    try {
      await cancelJob(busyJobId);
      report(t('stop'));
    } catch (err: any) {
      report(err?.message || s.cancelFailed);
    }
  };

  const report = (message: string) => {
    setNotice(message);
    onStatus?.(message);
  };

  // 提示条 6 秒后自动消失，避免一直挂着
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 6000);
    return () => clearTimeout(timer);
  }, [notice]);

  // 监听卡片发来的"打开灯箱"事件
  useEffect(() => {
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<LightboxRequest>).detail;
      if (detail && Array.isArray(detail.items) && detail.items.length > 0) setLightbox(detail);
    };
    window.addEventListener(LIGHTBOX_EVENT, onOpen);
    return () => window.removeEventListener(LIGHTBOX_EVENT, onOpen);
  }, []);

  // 默认停在「对话」档，但若当前模型只支持出图/出片，自动挪到它支持的档位，
  // 否则用户输入完点发送会被能力校验拦下、看起来像"没反应"
  useEffect(() => {
    if (!model || kind !== 'chat') return;
    const caps = model.capabilities || [];
    if (caps.includes('chat')) return;
    const next = (['image', 'video'] as StudioCardKind[]).find((item) => caps.includes(capabilityOf(item) as never));
    if (next) setKind(next);
  }, [model, kind]);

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

  // 选中卡片变化上报给外壳（属性检查器）
  useEffect(() => {
    if (!ready) return;
    const editor = editorRef.current;
    if (!editor) return;

    const emit = () => {
      const shape = editor.getSelectedShapes()[0];
      if (shape && shape.type === 'studio-card') {
        const metaRef = (shape as any).meta?.studioRef;
        onSelectionChange?.({
          ...toCardData(shape.props as unknown as StudioCardProps),
          shapeId: shape.id,
          ref: metaRef && metaRef.type && metaRef.id ? { type: metaRef.type, id: String(metaRef.id) } : null
        });
      } else {
        onSelectionChange?.(null);
      }
    };

    emit();
    const offDoc = editor.store.listen(emit, { scope: 'document' });
    const offSession = editor.store.listen(emit, { scope: 'session' });
    return () => {
      offDoc();
      offSession();
    };
  }, [ready, onSelectionChange]);

  const handleSave = async () => {
    const editor = editorRef.current;
    if (!editor) return;
    setSaving(true);
    report(t('saving'));
    try {
      const result = await saveDocument({
        id: docId || undefined,
        projectId: projectId || undefined,
        title: `${s.canvasTitle} ${new Date().toLocaleString().replace(/\//g, '-')}`,
        snapshot: { version: 2, editor: editor.getSnapshot() }
      });
      setDocId(result.id);
      localStorage.setItem(projectId ? `studio-last-document-${projectId}` : DOC_KEY, String(result.id));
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

  // 检查器操作：重跑 / 删除当前选中卡片
  useEffect(() => {
    if (!ready) return;
    const rerunSelected = async () => {
      const editor = editorRef.current;
      if (!editor) return false;
      const shape = editor.getSelectedShapes().find((item) => item.type === 'studio-card');
      if (!shape) return false;
      const props = shape.props as unknown as StudioCardProps;
      const kind = (props.kind || 'chat') as StudioCardKind;
      const linked = collectLinkedInput(editor, shape.id);
      editor.updateShape({ id: shape.id, type: 'studio-card', props: { status: 'running', error: '', jobId: '' } } as any);
        if (kind === 'image') {
          await rerunImageShape(editor, shape.id, projectId);
          setTimeout(() => saveRef.current?.(), 600);
          return true;
        }
      if (!model) {
        editor.updateShape({ id: shape.id, type: 'studio-card', props: { status: 'failed', error: t('notSelected') } } as any);
        return true;
      }
      try {
        await runCardJob({ editor, shapeId: shape.id, kind, prompt: props.prompt || props.title, providerKey, model, linked, lang, projectId: projectId || undefined });
      } catch (err: any) {
        editor.updateShape({ id: shape.id, type: 'studio-card', props: { status: 'failed', error: err?.message || t('taskFailed') } } as any);
      }
      setTimeout(() => saveRef.current?.(), 600);
      return true;
    };
    const deleteSelected = () => {
      const editor = editorRef.current;
      if (!editor) return false;
      const ids = editor.getSelectedShapeIds();
      if (ids.length === 0) return false;
      const urls: string[] = [];
      ids.forEach((id) => {
        const shape = editor.getShape(id);
        if (!shape || shape.type !== 'studio-card') return;
        const props = shape.props as unknown as StudioCardProps;
        try {
          (JSON.parse(props.imagesJson || '[]') as Array<{ url?: string }>).forEach((img) => {
            if (img?.url) urls.push(img.url);
          });
        } catch {
          /* 忽略坏数据 */
        }
        if (props.fileUrl) urls.push(props.fileUrl);
      });
      if (projectId && urls.length > 0) {
        void ignoreProjectMedia(projectId, urls).catch(() => {});
      }
      editor.deleteShapes(ids);
      onSelectionChange?.(null);
      setTimeout(() => saveRef.current?.(), 600);
      return true;
    };
    const runImageBatch = async (onlyFailed: boolean) => {
      const editor = editorRef.current;
      if (!editor) return 0;
      const ids = editor.getCurrentPageShapes()
        .filter((shape) => {
          if (shape.type !== 'studio-card') return false;
          const props = shape.props as unknown as StudioCardProps;
          return props.kind === 'image' && (!onlyFailed || props.status === 'failed');
        })
        .map((shape) => shape.id);
      let okCount = 0;
      for (let index = 0; index < ids.length; index += 1) {
        if (!editor.getShape(ids[index])) continue;
        onStatus?.(`${onlyFailed ? s.rerunFailed : s.rerun} ${index + 1}/${ids.length}`);
        if (await rerunImageShape(editor, ids[index], projectId)) okCount += 1;
      }
      if (ids.length > 0) setTimeout(() => saveRef.current?.(), 600);
      return okCount;
    };

    const attachSelectedRef = (ref: { type: 'job' | 'task' | 'deliverable' | 'task_run'; id: string } | null) => {
      const editor = editorRef.current;
      if (!editor) return false;
      const shape = editor.getSelectedShapes().find((item) => item.type === 'studio-card');
      if (!shape) return false;
      const meta = { ...(((shape as any).meta as Record<string, unknown>) || {}) } as Record<string, unknown>;
      if (ref) meta.studioRef = { type: ref.type, id: String(ref.id) };
      // tldraw updateShape 会合并 meta：必须显式写 null，不能只 delete 键
      else meta.studioRef = null;
      editor.updateShape({ id: shape.id, type: 'studio-card', meta } as any);
      // 立即保存，避免用户关联后立刻切走导致 meta 引用未落库
      void saveRef.current?.();
      return true;
    };

    onActionsReady?.({
      rerunSelected,
      deleteSelected,
      rerunAllImages: () => runImageBatch(false),
      rerunFailedImages: () => runImageBatch(true),
      attachSelectedRef
    });
  }, [ready, providerKey, model, projectId, lang, onActionsReady, onSelectionChange]);

  // 项目素材库出的图，自动同步为画布节点（按 URL 去重）
  useEffect(() => {
    if (!ready || !projectId) return;
    const editor = editorRef.current;
    if (!editor) return;
    let cancelled = false;
    const persist = async () => {
      if (cancelled) return;
      try {
        const result = await saveDocument({
          id: docIdRef.current || undefined,
          projectId: projectId || undefined,
          title: `${s.canvasTitle} ${new Date().toLocaleString().replace(/\//g, '-')}`,
          snapshot: { version: 2, editor: editor.getSnapshot() }
        });
        setDocId(result.id);
        localStorage.setItem(`studio-last-document-${projectId}`, String(result.id));
        report(t('saved'));
      } catch (err: any) {
        report(`${zh ? '画布保存失败：' : 'Canvas save failed: '}${err?.message || s.unknownError}`);
      }
    };
    Promise.all([fetchProjectMedia(projectId), fetchProject(projectId).catch(() => null), fetchProjectIgnored(projectId).catch(() => [])]).then(([list, project, ignored]) => {
      if (cancelled) return;
      const ignoredSet = new Set(Array.isArray(ignored) ? ignored : []);
      const nodes = [
        ...(list || []).filter((item) => item.operation !== 'video' && !ignoredSet.has(item.url)).map((item) => ({ url: item.url, kind: item.operation === 'audio' ? 'audio' : 'image', title: `${item.operation || (zh ? '图片' : 'Image')} · #${item.id}`, prompt: item.prompt || item.operation || '', referenceUrl: item.referenceUrl || '' })),
        ...((project?.sketches || []).filter((sketch) => !ignoredSet.has(sketch.url)).map((sketch, index) => ({ url: sketch.url, kind: 'image', title: `${zh ? '草图' : 'Sketch'} ${index + 1} · ${sketch.name}`, prompt: sketch.visionText || sketch.note || '', referenceUrl: '' })))
      ];
      if (nodes.length === 0) return;
      const existing = new Set<string>();
      const urlToId = new Map<string, string>();
      editor.getCurrentPageShapes().forEach((shape) => {
        const props = shape.props as unknown as StudioCardProps;
        if (props?.fileUrl) {
          existing.add(props.fileUrl);
          urlToId.set(props.fileUrl, shape.id);
        }
        if (!props?.imagesJson) return;
        try {
          (JSON.parse(props.imagesJson) as Array<{ url?: string }>).forEach((img) => {
            if (img?.url) {
              existing.add(img.url);
              urlToId.set(img.url, shape.id);
            }
          });
        } catch {
          /* 忽略坏数据 */
        }
      });
      const pending = nodes.filter((item) => !existing.has(item.url));
      if (pending.length === 0) {
        setTimeout(() => { if (!cancelled) void persist(); }, 1200);
        return;
      }
      const center = editor.getViewportPageBounds().center;
      const size = CARD_SIZES.image;
      pending.slice(0, 12).forEach((item, index) => {
        const cardKind: StudioCardKind = item.kind === 'audio' ? 'audio' : 'image';
        const base = createCardProps(cardKind, item.prompt || '', item.title);
        const shapeId = createShapeId();
        editor.createShape({
          id: shapeId,
          type: 'studio-card',
          x: center.x - size.w + (index % 3) * (size.w + 24),
          y: center.y - size.h / 2 + Math.floor(index / 3) * (size.h + 24),
          props: cardKind === 'audio'
            ? { ...base, status: 'succeeded', fileUrl: item.url }
            : { ...base, status: 'succeeded', imagesJson: JSON.stringify([{ url: item.url }]) }
        });
        urlToId.set(item.url, shapeId);
      });

      // 参考关系自动连线（去重）
      const linkPairs = new Set<string>();
      editor.getCurrentPageShapes().forEach((shape) => {
        if (shape.type !== 'arrow') return;
        try {
          const bindings = editor.getBindingsFromShape(shape.id, 'arrow');
          const start = bindings.find((binding: any) => binding.props?.terminal === 'start');
          const end = bindings.find((binding: any) => binding.props?.terminal === 'end');
          if (start && end) linkPairs.add(`${start.toId}->${end.toId}`);
        } catch {
          /* 忽略读取失败 */
        }
      });
      nodes.forEach((node) => {
        if (!node.referenceUrl) return;
        const sourceId = urlToId.get(node.referenceUrl);
        const targetId = urlToId.get(node.url);
        if (!sourceId || !targetId || sourceId === targetId) return;
        const key = `${sourceId}->${targetId}`;
        if (linkPairs.has(key)) return;
        const arrowId = createShapeId();
        editor.createShape({ id: arrowId, type: 'arrow', x: 0, y: 0, props: { start: { x: 0, y: 0 }, end: { x: 100, y: 0 } } as any });
        editor.createBindings([
          { fromId: arrowId, toId: sourceId, type: 'arrow', props: { terminal: 'start', normalizedAnchor: { x: 0.5, y: 0.5 }, isExact: false, isPrecise: false, snap: 'none' } },
          { fromId: arrowId, toId: targetId, type: 'arrow', props: { terminal: 'end', normalizedAnchor: { x: 0.5, y: 0.5 }, isExact: false, isPrecise: false, snap: 'none' } }
        ] as any);
        linkPairs.add(key);
      });

      report(zh ? `已同步 ${Math.min(12, pending.length)} 张项目图片到画布` : `Synced ${Math.min(12, pending.length)} project images to the canvas`);
      setTimeout(() => { if (!cancelled) void persist(); }, 1200);
    }).catch((err: any) => {
      if (cancelled) return;
      console.error('[canvas-sync]', err);
      report(`${zh ? '画布素材同步失败：' : 'Media sync failed: '}${err?.message || s.unknownError}`);
    });
    return () => {
      cancelled = true;
    };
  }, [ready, projectId]);

  const createCard = () => {
    const editor = editorRef.current;
    if (!editor || busyJobId) return;
    // 只传附件不写文字时，给一句默认指令，避免"传了文件却发不出去"
    const fallback = lang === 'en' ? 'Review the attached files and reply.' : '请阅读附件内容并给出结论。';
    const text = prompt.trim() || (attachments.length > 0 ? fallback : '');
    const label = cardLabel(lang, kind);
    if (!text) return report(t('needPrompt'));

    const slash = parseMediaSlash(text);
    if (slash) {
      const mediaTitle = zh ? slash.title.zh : slash.title.en;
      const imageSize = CARD_SIZES.image;
      const center = editor.getViewportPageBounds().center;
      const id = createShapeId();
      editor.createShape({
        id,
        type: 'studio-card',
        x: center.x - imageSize.w / 2,
        y: center.y - imageSize.h / 2,
        props: createCardProps('image', slash.prompt || mediaTitle, mediaTitle)
      });
      const linked = collectLinkedInput(editor, id);
      editor.select(id);
      setPrompt('');
      report(zh ? `媒体生成：${mediaTitle}` : `Media task: ${mediaTitle}`);
      (async () => {
        try {
          const result = await generateMedia({
            operation: slash.operation,
            prompt: slash.prompt || mediaTitle,
            referenceUrl: linked.imageUrl || undefined,
            size: '512x384',
            n: 1,
            projectId: projectId || undefined
          });
          editor.updateShape({
            id,
            type: 'studio-card',
            props: {
              status: 'succeeded',
              imagesJson: JSON.stringify((result.urls || []).map((url) => ({ url }))),
              text: result.prompt || ''
            }
          });
          report(zh ? `已生成：${mediaTitle}` : `Generated: ${mediaTitle}`);
          setTimeout(() => saveRef.current?.(), 800);
        } catch (err: any) {
          editor.updateShape({ id, type: 'studio-card', props: { status: 'failed', error: err?.message || s.genFailed } });
          report(err?.message || s.genFailed);
        }
      })();
      return;
    }
    if (!model) return report(t('needModel'));
    if (!model.capabilities.includes(capabilityOf(kind) as never)) {
      const caps = (model.capabilities || []).join(' / ');
      return report(zh ? `${model.label} 不支持「${label}」，它只支持：${caps}。请切换类型或换一个模型` : `${model.label} does not support ${label}. Supported: ${caps}. Switch the type or pick another model`);
    }

    const size = CARD_SIZES[kind];
    const center = editor.getViewportPageBounds().center;
    const id = createShapeId();
    const title = text.length > 26 ? `${text.slice(0, 26)}…` : text;
    editor.createShape({
      id,
      type: 'studio-card',
      x: center.x - size.w / 2,
      y: center.y - size.h / 2,
      props: createCardProps(kind, text, title)
    });

    const linked = collectLinkedInput(editor, id);
    editor.select(id);
    setPrompt('');
    report(t('cardCreated', { kind: label }));

    runCardJob({
      editor,
      shapeId: id,
      kind,
      prompt: text,
      providerKey,
      model,
      linked,
      lang,
      projectId: projectId || undefined,
      attachments,
      settings,
      onJobStart: (jobId) => setBusyJobId(jobId),
      onJobEnd: () => setBusyJobId(null)
    })
      .then(() => report(t('taskEnded', { kind: label })))
      .catch((err) => report(err?.message || t('taskFailed')))
      .finally(() => setAttachments([]));
  };

  /**
   * 灯箱里框选后提交局部重绘：原图不动，在它下方新建一张结果卡。
   * 未框选区域由后端保证像素不变（裁剪→重画→羽化贴回）。
   */
  const handleRedraw = async (payload: RedrawRequest) => {
    const editor = editorRef.current;
    if (!editor) return;
    if (!model) {
      report(t('needModel'));
      return;
    }
    const source = editor.getCurrentPageShapes().find((shape) => {
      if (shape.type !== 'studio-card') return false;
      const data = toCardData((shape as { props: StudioCardProps }).props);
      return data.images?.[0]?.url === payload.url;
    });
    const size = CARD_SIZES.image;
    const id = createShapeId();
    const x = source ? source.x : editor.getViewportPageBounds().center.x - size.w / 2;
    const y = source
      ? source.y + Number((source as { props: { h?: number } }).props.h || size.h) + 80
      : editor.getViewportPageBounds().center.y - size.h / 2;
    const title = lang === 'en' ? 'Local redraw' : '局部重绘';
    editor.createShape({
      id,
      type: 'studio-card',
      x,
      y,
      props: createCardProps('image', payload.prompt, title)
    });
    editor.select(id);
    report(lang === 'en' ? 'Redrawing the selected area…' : '正在重绘框选区域…');

    runRedrawJob({
      editor,
      shapeId: id,
      baseImageUrl: payload.url,
      region: payload.region,
      prompt: payload.prompt,
      providerKey,
      model,
      lang,
      projectId: projectId || undefined,
      onJobStart: (jobId) => setBusyJobId(jobId),
      onJobEnd: () => setBusyJobId(null)
    }).catch((err) => report(err?.message || (lang === 'en' ? 'Redraw failed' : '局部重绘失败')));
  };

  /** 打开对比浮层：先用 jobId 找回变体组，再拉同组版本与差异度 */
  const openCompare = async (jobId: string) => {
    setCompare({ groupId: '', baselineId: jobId, group: null, loading: true, error: null });
    try {
      const job = await getJob(jobId);
      const groupId = job.variantGroupId || '';
      if (!groupId) {
        setCompare(null);
        report(zh ? '这张图还没有其他版本，点卡片上的「新版」生成一个' : 'No other versions yet — use "New version" on the card to create one.');
        return;
      }
      const group = await fetchVariants(groupId, { baseline: jobId });
      setCompare({ groupId, baselineId: jobId, group, loading: false, error: null });
    } catch (err: any) {
      setCompare({ groupId: '', baselineId: jobId, group: null, loading: false, error: { code: err?.code, message: err?.message || s.compareFailed } });
    }
  };

  /** 换基准：数字交给后端按新基准重算 */
  const pickBaseline = async (jobId: string) => {
    const current = compareRef.current;
    if (!current?.groupId) return;
    setCompare({ ...current, baselineId: jobId, loading: true, error: null });
    try {
      const group = await fetchVariants(current.groupId, { baseline: jobId });
      setCompare({ groupId: current.groupId, baselineId: jobId, group, loading: false, error: null });
    } catch (err: any) {
      setCompare({ groupId: current.groupId, baselineId: jobId, group: null, loading: false, error: { code: err?.code, message: err?.message || s.compareFailed } });
    }
  };

  /** 用同一要求再生成一个版本：新卡片放在原卡片下方，归到同一变体组 */
  const newVariant = async (detail: VariantRequest) => {
    const editor = editorRef.current;
    if (!editor) return;
    if (!model) {
      report(t('needModel'));
      return;
    }
    const source = editor.getCurrentPageShapes().find((shape) => {
      if (shape.type !== 'studio-card') return false;
      return (shape.props as unknown as StudioCardProps).jobId === detail.jobId;
    });
    const size = CARD_SIZES.image;
    const x = source ? source.x : editor.getViewportPageBounds().center.x - size.w / 2;
    const y = source
      ? source.y + Number((source as { props: { h?: number } }).props.h || size.h) + 80
      : editor.getViewportPageBounds().center.y - size.h / 2;
    const prompt = detail.prompt || detail.title || '';
    const title = `${detail.title || (lang === 'en' ? 'Image' : '图片')} · ${lang === 'en' ? 'variant' : '新版本'}`;
    const id = createShapeId();
    editor.createShape({ id, type: 'studio-card', x, y, props: createCardProps('image', prompt, title) });
    editor.select(id);
    report(lang === 'en' ? 'Generating another version…' : '正在用同一要求生成新版本…');
    runCardJob({
      editor,
      shapeId: id,
      kind: 'image',
      prompt,
      providerKey,
      model,
      linked: { text: '', imageUrl: '' },
      lang,
      projectId: projectId || undefined,
      parentJobId: detail.jobId,
      onJobStart: (jobId) => setBusyJobId(jobId),
      onJobEnd: () => setBusyJobId(null)
    }).catch((err) => report(err?.message || s.genFailed));
  };

  const compareRef = useRef<CompareState | null>(null);
  compareRef.current = compare;
  const openCompareRef = useRef(openCompare);
  openCompareRef.current = openCompare;
  const newVariantRef = useRef(newVariant);
  newVariantRef.current = newVariant;

  // 监听卡片发来的"对比版本 / 再生成一版"事件（挂一次，回调走 ref 取最新）
  useEffect(() => {
    const onCompare = (event: Event) => {
      const detail = (event as CustomEvent<CompareRequest>).detail;
      if (detail?.jobId) void openCompareRef.current(detail.jobId);
    };
    const onVariant = (event: Event) => {
      const detail = (event as CustomEvent<VariantRequest>).detail;
      if (detail?.jobId) void newVariantRef.current(detail);
    };
    window.addEventListener(COMPARE_EVENT, onCompare);
    window.addEventListener(VARIANT_EVENT, onVariant);
    return () => {
      window.removeEventListener(COMPARE_EVENT, onCompare);
      window.removeEventListener(VARIANT_EVENT, onVariant);
    };
  }, []);

  return (
    <div
      className={`studio-canvas relative h-full w-full overflow-hidden rounded-[16px] border s-sunken ${p.outline}`}
      style={
        {
          '--tl-color-background': 'transparent',
          backgroundImage: 'radial-gradient(var(--s-grid) 1px, transparent 1px)',
          backgroundSize: '24px 24px',
          backgroundPosition: '12px 12px'
        } as React.CSSProperties
      }
    >
      <Tldraw
        shapeUtils={[StudioCardShapeUtil]}
        onMount={handleMount}
        overrides={UI_OVERRIDES}
        assetUrls={ASSET_URLS}
      />

      {lightbox ? (
        <ImageLightbox
          items={lightbox.items}
          startIndex={lightbox.index}
          lang={lang}
          onClose={() => setLightbox(null)}
          onRedraw={handleRedraw}
        />
      ) : null}

      {compare ? (
        <CompareOverlay
          lang={lang}
          group={compare.group}
          baselineId={compare.baselineId}
          loading={compare.loading}
          error={compare.error}
          onPickBaseline={(jobId) => void pickBaseline(jobId)}
          onRetry={() => {
            if (compare.groupId) void pickBaseline(compare.baselineId);
            else void openCompare(compare.baselineId);
          }}
          onClose={() => setCompare(null)}
        />
      ) : null}

      {/* 底部输入条：一处输入，五类产出；带附件上传、参数设置与停止 */}
      <div className="pointer-events-none absolute inset-x-0 bottom-6 z-30 flex flex-col items-center gap-2 px-4">
        {notice ? (
          <button
            type="button"
            onClick={() => setNotice('')}
            className="pointer-events-auto max-w-[560px] rounded-lg bg-red-500/92 px-3 py-1.5 text-center text-xs text-white shadow-lg"
          >
            {notice}
          </button>
        ) : null}
        <ComposerBar
          kind={kind}
          onKindChange={setKind}
          prompt={prompt}
          onPromptChange={setPrompt}
          onSubmit={createCard}
          busy={Boolean(busyJobId)}
          onStop={stopCurrent}
          model={model}
          attachments={attachments}
          onAttachmentsChange={setAttachments}
          settings={settings}
          onSettingsChange={patchSettings}
          projectId={projectId || null}
          onStatus={report}
        />
      </div>
    </div>
  );
};

export default StudioCanvas;
