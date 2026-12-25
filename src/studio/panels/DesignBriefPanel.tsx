import React, { useEffect, useState } from 'react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Chip from '../../ui/Chip';
import TextField from '../../ui/TextField';
import { useStudioUi } from '../ui/theme';
import {
  DesignBriefField,
  DesignBriefMissing,
  DesignBriefState,
  confirmDesignBrief,
  createDesignBriefDraft,
  fetchDesignBrief,
  reviseDesignBrief,
  updateDesignBrief
} from '../api/studioClient';

/** 面板内固定文案，中英各一份 */
const TEXT = {
  zh: {
    title: '设计 Brief（G1 设计条件）',
    draft: '草稿',
    g1Confirmed: 'G1 已确认',
    saveDraft: '保存草稿',
    confirmG1: '确认 G1',
    revise: '修订新版本',
    loading: '加载中…',
    empty: '还没有设计 Brief。将根据「设计条件」「场地解读」和项目参数抽取草稿，缺项会明确列出，不编造默认值。',
    generateDraft: '生成 Brief 草稿',
    draftGenerated: '已生成设计 Brief 草稿',
    loadFailed: '设计 Brief 加载失败',
    actionFailed: '操作失败',
    draftSaved: '草稿已保存',
    g1Locked: 'G1 已确认并锁定',
    revised: '已生成新修订版本',
    pending: '待补充',
    sourcePrefix: '依据：',
    viewSource: '查看原文依据',
    fTotalArea: '总建筑面积',
    fFloors: '层数',
    fBedrooms: '卧室数量',
    fBathrooms: '卫生间数量',
    fCars: '车位数量',
    fSiteArea: '用地面积'
  },
  en: {
    title: 'Design brief (G1 program)',
    draft: 'Draft',
    g1Confirmed: 'G1 confirmed',
    saveDraft: 'Save draft',
    confirmG1: 'Confirm G1',
    revise: 'Revise',
    loading: 'Loading…',
    empty: 'No design brief yet. A draft is extracted from the design conditions, site analysis and project parameters; missing items are listed explicitly instead of being invented.',
    generateDraft: 'Generate draft brief',
    draftGenerated: 'Draft design brief created',
    loadFailed: 'Failed to load design brief',
    actionFailed: 'Action failed',
    draftSaved: 'Draft saved',
    g1Locked: 'G1 confirmed and locked',
    revised: 'New revision created',
    pending: 'To be added',
    sourcePrefix: 'Source: ',
    viewSource: 'View source text',
    fTotalArea: 'Total floor area',
    fFloors: 'Floors',
    fBedrooms: 'Bedrooms',
    fBathrooms: 'Bathrooms',
    fCars: 'Parking spaces',
    fSiteArea: 'Site area'
  }
};

type TextKey = keyof typeof TEXT.zh;

const NUMERIC_FIELDS = ['totalArea', 'floors', 'bedrooms', 'bathrooms', 'cars', 'siteArea', 'lotW', 'lotH', 'minLevel', 'maxLevel', 'levelDrop', 'datum'];
/** 必填项只保留字段 key，文案按语言取词 */
const REQUIRED: Array<{ key: string; textKey: TextKey }> = [
  { key: 'totalArea', textKey: 'fTotalArea' },
  { key: 'floors', textKey: 'fFloors' },
  { key: 'bedrooms', textKey: 'fBedrooms' },
  { key: 'bathrooms', textKey: 'fBathrooms' },
  { key: 'cars', textKey: 'fCars' },
  { key: 'siteArea', textKey: 'fSiteArea' }
];

/** 设计 Brief 面板：抽取草稿 -> 字段确认 -> G1 锁定 -> 修订新版本 */
const DesignBriefPanel: React.FC<{ projectId: number; onNotify?: (msg: string) => void }> = ({ projectId, onNotify }) => {
  const { lang } = useStudioUi();
  const zh = lang === 'zh';
  const s = TEXT[zh ? 'zh' : 'en'];
  const [state, setState] = useState<DesignBriefState | null>(null);
  const [fields, setFields] = useState<Record<string, DesignBriefField>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);

  const applyState = (next: DesignBriefState) => {
    setState(next);
    setFields({ ...(next.currentVersion?.content?.fields || {}) });
    setDirty(false);
  };

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetchDesignBrief(projectId)
      .then((data) => {
        if (!alive) return;
        setState(data);
        setFields({ ...(data.currentVersion?.content?.fields || {}) });
        setDirty(false);
      })
      .catch((err) => onNotify?.(err?.message || s.loadFailed))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [projectId]);

  const run = async (action: () => Promise<DesignBriefState>, done: string) => {
    setBusy(true);
    try {
      const next = await action();
      applyState(next);
      window.dispatchEvent(new CustomEvent('studio:brief-updated'));
      onNotify?.(done);
    } catch (err: any) {
      onNotify?.(err?.message || s.actionFailed);
    } finally {
      setBusy(false);
    }
  };

  const current = state?.currentVersion || null;
  const isDraft = current?.status === 'draft';
  const missing: DesignBriefMissing[] = REQUIRED
    .filter(({ key }) => fields[key]?.value == null || fields[key]?.value === '')
    .map(({ key, textKey }) => ({ key, label: s[textKey], reason: '未在设计条件/场地资料中提取到，需人工确认' }));

  const setValue = (key: string, raw: string) => {
    const value = raw === '' ? null : Number(raw);
    if (value != null && !Number.isFinite(value)) return;
    setFields((prev) => ({ ...prev, [key]: { ...prev[key], value } }));
    setDirty(true);
  };

  const save = async () => {
    if (!state?.brief || !current) return;
    await run(
      () => updateDesignBrief(state.brief!.id, {
        expectedVersion: current.version,
        content: { ...(current.content || {}), fields },
        missing
      }),
      s.draftSaved
    );
  };

  const confirm = async () => {
    if (!state?.brief || !current) return;
    const confirmText = zh
      ? `仍有 ${missing.length} 项缺失（${missing.map((m) => m.label).join('、')}）。确认以“待补充”状态锁定 G1 吗？`
      : `${missing.length} item(s) still missing (${missing.map((m) => m.label).join(', ')}). Lock G1 with these marked as "${s.pending}"?`;
    if (missing.length > 0 && !window.confirm(confirmText)) return;
    await run(() => confirmDesignBrief(state.brief!.id, current.version), s.g1Locked);
  };

  const revise = async () => {
    if (!state?.brief) return;
    await run(() => reviseDesignBrief(state.brief!.id), s.revised);
  };

  return (
    <Card>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
        <span className="kb-label">{s.title}</span>
        {current && <Chip tone={isDraft ? 'neutral' : 'accent'}>v{current.version} · {isDraft ? s.draft : s.g1Confirmed}</Chip>}
        <span style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
          {isDraft && (
            <>
              <Button size="sm" variant="ghost" loading={busy} disabled={!dirty} style={{ height: 26 }} onClick={save}>{s.saveDraft}</Button>
              <Button size="sm" variant="tonal" loading={busy} style={{ height: 26 }} onClick={confirm}>{s.confirmG1}</Button>
            </>
          )}
          {current && !isDraft && (
            <Button size="sm" variant="ghost" loading={busy} style={{ height: 26 }} onClick={revise}>{s.revise}</Button>
          )}
        </span>
      </div>

      {loading && <p className="kb-caption" style={{ margin: 0 }}>{s.loading}</p>}

      {!loading && !current && (
        <>
          <p className="kb-caption" style={{ margin: 0 }}>{s.empty}</p>
          <Button
            size="sm"
            variant="tonal"
            loading={busy}
            style={{ marginTop: 10, height: 26 }}
            onClick={() => run(() => createDesignBriefDraft(projectId), s.draftGenerated)}
          >
            {s.generateDraft}
          </Button>
        </>
      )}

      {!loading && current && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: 8, marginTop: 6 }}>
            {Object.entries(fields)
              .filter(([key]) => key !== 'designConditions' && key !== 'siteAnalysis')
              .map(([key, field]) => {
                const caption = `${field.label}${field.unit ? (zh ? `（${field.unit}）` : ` (${field.unit})`) : ''}`;
                if (NUMERIC_FIELDS.includes(key) && isDraft) {
                  return (
                    <TextField
                      key={key}
                      label={caption}
                      hint={field.source ? `${s.sourcePrefix}${field.source}` : undefined}
                      style={{ height: 30 }}
                      value={field.value == null ? '' : String(field.value)}
                      placeholder={s.pending}
                      onChange={(e) => setValue(key, e.target.value)}
                    />
                  );
                }
                return (
                  <label key={key} style={{ display: 'grid', gap: 3 }}>
                    <span className="kb-caption">{caption}</span>
                    <span className="kb-body" style={{ fontSize: 13 }}>{field.value == null || field.value === '' ? s.pending : String(field.value)}</span>
                    {field.source && <span className="kb-caption" style={{ fontSize: 11 }}>{s.sourcePrefix}{field.source}</span>}
                  </label>
                );
              })}
          </div>

          {missing.length > 0 && (
            <div style={{ marginTop: 10, padding: '8px 10px', borderRadius: 8, background: 'var(--kb-surface-2)' }}>
              <span className="kb-caption" style={{ color: 'var(--kb-warn, #b45309)' }}>
                {zh
                  ? `缺项（${missing.length}）：${missing.map((m) => m.label).join('、')} — 确认前请补全或在 G1 时注明“待补充”。`
                  : `Missing (${missing.length}): ${missing.map((m) => m.label).join(', ')} — fill them in before confirming, or mark them as "${s.pending}" at G1.`}
              </span>
            </div>
          )}

          {(fields.designConditions?.value || fields.siteAnalysis?.value) && (
            <details style={{ marginTop: 10 }}>
              <summary className="kb-caption">{s.viewSource}</summary>
              {fields.designConditions?.value ? <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, margin: '6px 0' }}>{String(fields.designConditions.value)}</pre> : null}
              {fields.siteAnalysis?.value ? <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, margin: '6px 0' }}>{String(fields.siteAnalysis.value)}</pre> : null}
            </details>
          )}

          {!isDraft && (
            <p className="kb-caption" style={{ marginTop: 8, marginBottom: 0 }}>
              {current.confirmedAt
                ? (zh ? `已于 ${current.confirmedAt} 确认锁定。` : `Confirmed and locked at ${current.confirmedAt}. `)
                : (zh ? '已确认锁定。' : 'Confirmed and locked. ')}
              {zh ? '修订会生成新草稿并需重新确认 G1；下游任务在未确认前会被拦截。' : 'Revising creates a new draft that needs G1 confirmation again; downstream tasks are blocked until then.'}
            </p>
          )}
          {state?.affectedTasks && state.affectedTasks.length > 0 && (
            <p className="kb-caption" style={{ marginTop: 6, marginBottom: 0 }}>
              {zh
                ? `修订后被影响的任务 ${state.affectedTasks.length} 项（未完成任务需按新 Brief 复核）。`
                : `${state.affectedTasks.length} task(s) affected by the revision (open tasks must be re-checked against the new brief).`}
            </p>
          )}
        </>
      )}
    </Card>
  );
};

export default DesignBriefPanel;
