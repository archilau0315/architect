import React, { useEffect, useState } from 'react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Chip from '../../ui/Chip';
import Select from '../../ui/Select';
import Textarea from '../../ui/Textarea';
import { useStudioUi } from '../ui/theme';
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

/** 面板内固定文案，中英各一份 */
const TEXT = {
  zh: {
    title: '整套汇报装配',
    assembleCurrent: '装配当前项目汇报',
    generateRetro: '生成复盘技能候选',
    empty: '还没有汇报版本；点击「装配当前项目汇报」生成 v1。',
    selectVersion: '选择汇报版本',
    viewHtml: '查看汇报 HTML',
    exportOffline: '导出离线包',
    downloadBundle: '下载离线包',
    section: '章节',
    sectionLabel: '汇报章节',
    previewPrefix: '当前内容预览：',
    sectionContent: '章节内容',
    saveAsNewVersion: '保存为新版本',
    versionCompare: '版本比较',
    compareOld: '比较旧版本',
    compareNew: '比较新版本',
    compare: '比较',
    loadFailed: '汇报加载失败',
    assembleFailed: '装配失败',
    saveFailed: '保存失败',
    compareFailed: '比较失败',
    exportFailed: '导出失败',
    retroFailed: '复盘候选生成失败',
    selectTwoVersions: '请选择两个版本',
    versionsIdentical: '两个版本一致',
    stChanged: '已修改',
    stAdded: '新增',
    stRemoved: '删除'
  },
  en: {
    title: 'Reports',
    assembleCurrent: 'Assemble report',
    generateRetro: 'Generate retro skill candidate',
    empty: 'No report versions yet. Click Assemble report to create v1.',
    selectVersion: 'Select report version',
    viewHtml: 'View report HTML',
    exportOffline: 'Export offline bundle',
    downloadBundle: 'Download bundle',
    section: 'Section',
    sectionLabel: 'Report section',
    previewPrefix: 'Current content: ',
    sectionContent: 'Section content',
    saveAsNewVersion: 'Save as new version',
    versionCompare: 'Compare versions',
    compareOld: 'Older version',
    compareNew: 'Newer version',
    compare: 'Compare',
    loadFailed: 'Failed to load reports',
    assembleFailed: 'Assembly failed',
    saveFailed: 'Save failed',
    compareFailed: 'Comparison failed',
    exportFailed: 'Export failed',
    retroFailed: 'Failed to generate retro candidate',
    selectTwoVersions: 'Select two versions',
    versionsIdentical: 'The two versions are identical',
    stChanged: 'Changed',
    stAdded: 'Added',
    stRemoved: 'Removed'
  }
};

type TextKey = keyof typeof TEXT.zh;

/** 差异状态 → 文案键 */
const DIFF_STATUS: Record<string, TextKey> = { changed: 'stChanged', added: 'stAdded', removed: 'stRemoved' };

/** E-03 整套汇报装配、局部修改、版本比较、离线包（项目级） */
const ReportsPanel: React.FC<{ projectId: number; onNotify?: (msg: string) => void }> = ({ projectId, onNotify }) => {
  const { lang } = useStudioUi();
  const zh = lang === 'zh';
  const s = TEXT[zh ? 'zh' : 'en'];
  const diffLabel = (status: string) => {
    const key = DIFF_STATUS[status];
    return key ? s[key] : status;
  };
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
    } catch (err: any) { onNotify?.(err?.message || s.loadFailed); }
  };

  useEffect(() => { setSelectedId(null); setDetail(null); void load(null); }, [projectId]);

  const assemble = async () => {
    setBusy(true);
    try { const r = await assembleReport(projectId); onNotify?.(zh ? `已装配汇报 v${r.version}` : `Report v${r.version} assembled`); await load(r.id); }
    catch (err: any) { onNotify?.(err?.message || s.assembleFailed); }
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
    try { const r = await updateReportSection(selectedId, sectionKey, sectionContent); onNotify?.(zh ? `已保存为新版本 v${r.version}` : `Saved as new version v${r.version}`); await load(r.id); }
    catch (err: any) { onNotify?.(err?.message || s.saveFailed); }
    finally { setBusy(false); }
  };

  const compare = async () => {
    if (!compareA || !compareB) { onNotify?.(s.selectTwoVersions); return; }
    setBusy(true);
    try {
      const result = await compareReports(projectId, Number(compareA), Number(compareB));
      setDiff(result.changes || []);
      onNotify?.(result.changed
        ? (zh ? `发现 ${result.changes.length} 处差异` : `${result.changes.length} difference(s) found`)
        : s.versionsIdentical);
    } catch (err: any) { onNotify?.(err?.message || s.compareFailed); }
    finally { setBusy(false); }
  };

  const doExport = async () => {
    if (!selectedId) return;
    setBusy(true);
    try { const r = await exportReport(selectedId); setExportUrl(r.url); onNotify?.(zh ? `离线包已生成（${r.files} 个文件）` : `Offline bundle created (${r.files} files)`); }
    catch (err: any) { onNotify?.(err?.message || s.exportFailed); }
    finally { setBusy(false); }
  };

  const retro = async () => {
    setBusy(true);
    try { const c = await generateRetroCandidate(projectId); onNotify?.(zh ? `已生成复盘技能候选：${c.name}（草稿，待审核）` : `Retro skill candidate created: ${c.name} (draft, pending review)`); }
    catch (err: any) { onNotify?.(err?.message || s.retroFailed); }
    finally { setBusy(false); }
  };

  const firstPreview = detail?.content?.sections?.find((s) => s.key === sectionKey);

  return (
    <Card>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
        <span className="kb-label">{s.title}</span>
        <Chip>{reports.length}</Chip>
        <Button size="sm" variant="tonal" loading={busy} style={{ height: 26, marginLeft: 'auto' }} onClick={assemble}>{s.assembleCurrent}</Button>
        <Button size="sm" variant="ghost" loading={busy} style={{ height: 26 }} onClick={retro}>{s.generateRetro}</Button>
      </div>
      {reports.length === 0 ? (
        <p className="kb-caption" style={{ margin: 0 }}>{s.empty}</p>
      ) : (
        <>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <Select aria-label={s.selectVersion} style={{ height: 28, maxWidth: 260 }} value={selectedId || ''} onChange={(e) => void pickReport(Number(e.target.value))}>
              {reports.map((r) => <option key={r.id} value={r.id}>v{r.version} · {r.title}</option>)}
            </Select>
            {detail?.fileUrl && <a className="kb-caption" href={detail.fileUrl} target="_blank" rel="noreferrer">{s.viewHtml}</a>}
            <Button size="sm" variant="ghost" loading={busy} style={{ height: 26 }} onClick={doExport}>{s.exportOffline}</Button>
            {exportUrl && <a className="kb-caption" href={exportUrl} target="_blank" rel="noreferrer">{s.downloadBundle}</a>}
          </div>
          {detail?.content?.sections && (
            <>
              <div style={{ marginTop: 8, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <span className="kb-caption">{s.section}</span>
                <Select aria-label={s.sectionLabel} style={{ height: 28, maxWidth: 180 }} value={sectionKey} onChange={(e) => pickSection(e.target.value)}>
                  {detail.content.sections.map((sec) => <option key={sec.key} value={sec.key}>{sec.title}</option>)}
                </Select>
                <span className="kb-caption">{s.previewPrefix}{String(firstPreview?.content || '').slice(0, 60)}{String(firstPreview?.content || '').length > 60 ? '…' : ''}</span>
              </div>
              <Textarea className="mt-1.5" aria-label={s.sectionContent} style={{ minHeight: 74 }} value={sectionContent} onChange={(e) => setSectionContent(e.target.value)} />
              <div style={{ marginTop: 6 }}>
                <Button size="sm" variant="tonal" loading={busy} style={{ height: 26 }} onClick={save}>{s.saveAsNewVersion}</Button>
              </div>
            </>
          )}
          <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--kb-line)', display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <span className="kb-caption">{s.versionCompare}</span>
            <Select aria-label={s.compareOld} style={{ height: 28, width: 80 }} value={compareA} onChange={(e) => setCompareA(e.target.value)}>
              {reports.map((r) => <option key={r.id} value={r.version}>v{r.version}</option>)}
            </Select>
            <span className="kb-caption">→</span>
            <Select aria-label={s.compareNew} style={{ height: 28, width: 80 }} value={compareB} onChange={(e) => setCompareB(e.target.value)}>
              {reports.map((r) => <option key={r.id} value={r.version}>v{r.version}</option>)}
            </Select>
            <Button size="sm" variant="ghost" loading={busy} style={{ height: 28 }} onClick={compare}>{s.compare}</Button>
            {diff.map((c) => (
              <span key={c.key} className="kb-caption">· {c.title || c.key}{zh ? '：' : ': '}{diffLabel(c.status)}</span>
            ))}
          </div>
        </>
      )}
    </Card>
  );
};

export default ReportsPanel;
