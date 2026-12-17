import React, { useEffect, useState } from 'react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Chip from '../../ui/Chip';
import {
  Report,
  assembleReport,
  compareReports,
  exportReport,
  fetchReport,
  fetchReports,
  generateRetroCandidate,
  updateReportSection
} from '../api/studioClient';

/** E-03 整套汇报装配、局部修改、版本比较、离线包（项目级） */
const ReportsPanel: React.FC<{ projectId: number; onNotify?: (msg: string) => void }> = ({ projectId, onNotify }) => {
  const [reports, setReports] = useState<Report[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<Report | null>(null);
  const [sectionKey, setSectionKey] = useState('');
  const [sectionContent, setSectionContent] = useState('');
  const [compareA, setCompareA] = useState('');
  const [compareB, setCompareB] = useState('');
  const [diff, setDiff] = useState<Array<{ key: string; status: string; title?: string }>>([]);
  const [exportUrl, setExportUrl] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async (preferId?: number | null) => {
    try {
      const list = await fetchReports(projectId);
      setReports(list);
      const nextId = preferId || selectedId || list[0]?.id || null;
      setSelectedId(nextId);
      if (nextId) {
        const d = await fetchReport(nextId);
        setDetail(d);
        const first = d.content?.sections?.[0];
        if (first) { setSectionKey(first.key); setSectionContent(first.content); }
        const versions = d.content?.sections ? list.map((r) => r.version) : list.map((r) => r.version);
        if (list.length > 0) { setCompareA(String(list[list.length - 1].version)); setCompareB(String(list[0].version)); }
        setDiff([]); setExportUrl('');
      } else setDetail(null);
    } catch (err: any) { onNotify?.(err?.message || '汇报加载失败'); }
  };

  useEffect(() => { setSelectedId(null); setDetail(null); void load(null); }, [projectId]);

  const assemble = async () => {
    setBusy(true);
    try { const r = await assembleReport(projectId); onNotify?.(`已装配汇报 v${r.version}`); await load(r.id); }
    catch (err: any) { onNotify?.(err?.message || '装配失败'); }
    finally { setBusy(false); }
  };

  const pickReport = async (id: number) => {
    setSelectedId(id);
    const d = await fetchReport(id);
    setDetail(d);
    const first = d.content?.sections?.[0];
    if (first) { setSectionKey(first.key); setSectionContent(first.content); }
    setDiff([]); setExportUrl('');
  };

  const pickSection = (key: string) => {
    const s = detail?.content?.sections?.find((item) => item.key === key);
    setSectionKey(key);
    setSectionContent(s?.content || '');
  };

  const save = async () => {
    if (!selectedId || !sectionKey) return;
    setBusy(true);
    try { const r = await updateReportSection(selectedId, sectionKey, sectionContent); onNotify?.(`已保存为新版本 v${r.version}`); await load(r.id); }
    catch (err: any) { onNotify?.(err?.message || '保存失败'); }
    finally { setBusy(false); }
  };

  const compare = async () => {
    if (!compareA || !compareB) { onNotify?.('请选择两个版本'); return; }
    setBusy(true);
    try {
      const result = await compareReports(projectId, Number(compareA), Number(compareB));
      setDiff(result.changes || []);
      onNotify?.(result.changed ? `发现 ${result.changes.length} 处差异` : '两个版本一致');
    } catch (err: any) { onNotify?.(err?.message || '比较失败'); }
    finally { setBusy(false); }
  };

  const doExport = async () => {
    if (!selectedId) return;
    setBusy(true);
    try { const r = await exportReport(selectedId); setExportUrl(r.url); onNotify?.(`离线包已生成（${r.files} 个文件）`); }
    catch (err: any) { onNotify?.(err?.message || '导出失败'); }
    finally { setBusy(false); }
  };

  const retro = async () => {
    setBusy(true);
    try { const c = await generateRetroCandidate(projectId); onNotify?.(`已生成复盘技能候选：${c.name}（草稿，待审核）`); }
    catch (err: any) { onNotify?.(err?.message || '复盘候选生成失败'); }
    finally { setBusy(false); }
  };

  const firstPreview = detail?.content?.sections?.find((s) => s.key === sectionKey);

  return (
    <Card>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
        <span className="kb-label">整套汇报装配</span>
        <Chip>{reports.length}</Chip>
        <Button size="sm" variant="tonal" loading={busy} style={{ height: 26, marginLeft: 'auto' }} onClick={assemble}>装配当前项目汇报</Button>
        <Button size="sm" variant="ghost" loading={busy} style={{ height: 26 }} onClick={retro}>生成复盘技能候选</Button>
      </div>
      {reports.length === 0 ? (
        <p className="kb-caption" style={{ margin: 0 }}>还没有汇报版本；点击「装配当前项目汇报」生成 v1。</p>
      ) : (
        <>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <select className="kb-input" aria-label="选择汇报版本" style={{ height: 28, maxWidth: 260 }} value={selectedId || ''} onChange={(e) => void pickReport(Number(e.target.value))}>
              {reports.map((r) => <option key={r.id} value={r.id}>v{r.version} · {r.title}</option>)}
            </select>
            {detail?.fileUrl && <a className="kb-caption" href={detail.fileUrl} target="_blank" rel="noreferrer">查看汇报 HTML</a>}
            <Button size="sm" variant="ghost" loading={busy} style={{ height: 26 }} onClick={doExport}>导出离线包</Button>
            {exportUrl && <a className="kb-caption" href={exportUrl} target="_blank" rel="noreferrer">下载离线包</a>}
          </div>
          {detail?.content?.sections && (
            <>
              <div style={{ marginTop: 8, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <span className="kb-caption">章节</span>
                <select className="kb-input" aria-label="汇报章节" style={{ height: 28, maxWidth: 180 }} value={sectionKey} onChange={(e) => pickSection(e.target.value)}>
                  {detail.content.sections.map((s) => <option key={s.key} value={s.key}>{s.title}</option>)}
                </select>
                <span className="kb-caption">当前内容预览：{String(firstPreview?.content || '').slice(0, 60)}{String(firstPreview?.content || '').length > 60 ? '…' : ''}</span>
              </div>
              <textarea className="kb-input" aria-label="章节内容" style={{ width: '100%', minHeight: 74, marginTop: 6, padding: 8 }} value={sectionContent} onChange={(e) => setSectionContent(e.target.value)} />
              <div style={{ marginTop: 6 }}>
                <Button size="sm" variant="tonal" loading={busy} style={{ height: 26 }} onClick={save}>保存为新版本</Button>
              </div>
            </>
          )}
          <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--kb-line)', display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <span className="kb-caption">版本比较</span>
            <select className="kb-input" aria-label="比较旧版本" style={{ height: 28, width: 80 }} value={compareA} onChange={(e) => setCompareA(e.target.value)}>
              {reports.map((r) => <option key={r.id} value={r.version}>v{r.version}</option>)}
            </select>
            <span className="kb-caption">→</span>
            <select className="kb-input" aria-label="比较新版本" style={{ height: 28, width: 80 }} value={compareB} onChange={(e) => setCompareB(e.target.value)}>
              {reports.map((r) => <option key={r.id} value={r.version}>v{r.version}</option>)}
            </select>
            <Button size="sm" variant="ghost" loading={busy} style={{ height: 28 }} onClick={compare}>比较</Button>
            {diff.map((c) => (
              <span key={c.key} className="kb-caption">· {c.title || c.key}：{c.status === 'changed' ? '已修改' : c.status === 'added' ? '新增' : '删除'}</span>
            ))}
          </div>
        </>
      )}
    </Card>
  );
};

export default ReportsPanel;
