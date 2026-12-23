import React, { useEffect, useState } from 'react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Chip from '../../ui/Chip';
import TextField from '../../ui/TextField';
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

const NUMERIC_FIELDS = ['totalArea', 'floors', 'bedrooms', 'bathrooms', 'cars', 'siteArea', 'lotW', 'lotH', 'minLevel', 'maxLevel', 'levelDrop', 'datum'];
const REQUIRED: Array<{ key: string; label: string }> = [
  { key: 'totalArea', label: '总建筑面积' },
  { key: 'floors', label: '层数' },
  { key: 'bedrooms', label: '卧室数量' },
  { key: 'bathrooms', label: '卫生间数量' },
  { key: 'cars', label: '车位数量' },
  { key: 'siteArea', label: '用地面积' }
];

/** 设计 Brief 面板：抽取草稿 -> 字段确认 -> G1 锁定 -> 修订新版本 */
const DesignBriefPanel: React.FC<{ projectId: number; onNotify?: (msg: string) => void }> = ({ projectId, onNotify }) => {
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
      .catch((err) => onNotify?.(err?.message || '设计 Brief 加载失败'))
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
      onNotify?.(err?.message || '操作失败');
    } finally {
      setBusy(false);
    }
  };

  const current = state?.currentVersion || null;
  const isDraft = current?.status === 'draft';
  const missing: DesignBriefMissing[] = REQUIRED
    .filter(({ key }) => fields[key]?.value == null || fields[key]?.value === '')
    .map(({ key, label }) => ({ key, label, reason: '未在设计条件/场地资料中提取到，需人工确认' }));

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
      '草稿已保存'
    );
  };

  const confirm = async () => {
    if (!state?.brief || !current) return;
    if (missing.length > 0 && !window.confirm(`仍有 ${missing.length} 项缺失（${missing.map((m) => m.label).join('、')}）。确认以“待补充”状态锁定 G1 吗？`)) return;
    await run(() => confirmDesignBrief(state.brief!.id, current.version), 'G1 已确认并锁定');
  };

  const revise = async () => {
    if (!state?.brief) return;
    await run(() => reviseDesignBrief(state.brief!.id), '已生成新修订版本');
  };

  return (
    <Card>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
        <span className="kb-label">设计 Brief（G1 设计条件）</span>
        {current && <Chip tone={isDraft ? 'neutral' : 'accent'}>v{current.version} · {isDraft ? '草稿' : 'G1 已确认'}</Chip>}
        <span style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
          {isDraft && (
            <>
              <Button size="sm" variant="ghost" loading={busy} disabled={!dirty} style={{ height: 26 }} onClick={save}>保存草稿</Button>
              <Button size="sm" variant="tonal" loading={busy} style={{ height: 26 }} onClick={confirm}>确认 G1</Button>
            </>
          )}
          {current && !isDraft && (
            <Button size="sm" variant="ghost" loading={busy} style={{ height: 26 }} onClick={revise}>修订新版本</Button>
          )}
        </span>
      </div>

      {loading && <p className="kb-caption" style={{ margin: 0 }}>加载中…</p>}

      {!loading && !current && (
        <>
          <p className="kb-caption" style={{ margin: 0 }}>还没有设计 Brief。将根据「设计条件」「场地解读」和项目参数抽取草稿，缺项会明确列出，不编造默认值。</p>
          <Button
            size="sm"
            variant="tonal"
            loading={busy}
            style={{ marginTop: 10, height: 26 }}
            onClick={() => run(() => createDesignBriefDraft(projectId), '已生成设计 Brief 草稿')}
          >
            生成 Brief 草稿
          </Button>
        </>
      )}

      {!loading && current && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: 8, marginTop: 6 }}>
            {Object.entries(fields)
              .filter(([key]) => key !== 'designConditions' && key !== 'siteAnalysis')
              .map(([key, field]) => {
                const caption = `${field.label}${field.unit ? `（${field.unit}）` : ''}`;
                if (NUMERIC_FIELDS.includes(key) && isDraft) {
                  return (
                    <TextField
                      key={key}
                      label={caption}
                      hint={field.source ? `依据：${field.source}` : undefined}
                      style={{ height: 30 }}
                      value={field.value == null ? '' : String(field.value)}
                      placeholder="待补充"
                      onChange={(e) => setValue(key, e.target.value)}
                    />
                  );
                }
                return (
                  <label key={key} style={{ display: 'grid', gap: 3 }}>
                    <span className="kb-caption">{caption}</span>
                    <span className="kb-body" style={{ fontSize: 13 }}>{field.value == null || field.value === '' ? '待补充' : String(field.value)}</span>
                    {field.source && <span className="kb-caption" style={{ fontSize: 11 }}>依据：{field.source}</span>}
                  </label>
                );
              })}
          </div>

          {missing.length > 0 && (
            <div style={{ marginTop: 10, padding: '8px 10px', borderRadius: 8, background: 'var(--kb-surface-2)' }}>
              <span className="kb-caption" style={{ color: 'var(--kb-warn, #b45309)' }}>缺项（{missing.length}）：{missing.map((m) => m.label).join('、')} — 确认前请补全或在 G1 时注明“待补充”。</span>
            </div>
          )}

          {(fields.designConditions?.value || fields.siteAnalysis?.value) && (
            <details style={{ marginTop: 10 }}>
              <summary className="kb-caption">查看原文依据</summary>
              {fields.designConditions?.value ? <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, margin: '6px 0' }}>{String(fields.designConditions.value)}</pre> : null}
              {fields.siteAnalysis?.value ? <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, margin: '6px 0' }}>{String(fields.siteAnalysis.value)}</pre> : null}
            </details>
          )}

          {!isDraft && (
            <p className="kb-caption" style={{ marginTop: 8, marginBottom: 0 }}>
              {current.confirmedAt ? `已于 ${current.confirmedAt} 确认锁定。` : '已确认锁定。'}修订会生成新草稿并需重新确认 G1；下游任务在未确认前会被拦截。
            </p>
          )}
          {state?.affectedTasks && state.affectedTasks.length > 0 && (
            <p className="kb-caption" style={{ marginTop: 6, marginBottom: 0 }}>
              修订后被影响的任务 {state.affectedTasks.length} 项（未完成任务需按新 Brief 复核）。
            </p>
          )}
        </>
      )}
    </Card>
  );
};

export default DesignBriefPanel;
