import React, { useEffect, useState } from 'react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Chip from '../../ui/Chip';
import Select from '../../ui/Select';
import TextField from '../../ui/TextField';
import { useStudioUi } from '../ui/theme';
import {
  Artifact,
  adoptArtifactVersion,
  addArtifactVersion,
  fetchArtifact,
  fetchArtifacts
} from '../api/studioClient';

/** 面板内固定文案，中英各一份 */
const TEXT = {
  zh: {
    title: '素材来源与版本',
    hint: '新素材自动补建版本；追加版本不覆盖旧版本',
    loading: '加载中…',
    empty: '还没有素材产物。生成图片/视频/音频后会出现在这里。',
    selectAria: '选择素材产物',
    current: '当前',
    history: '历史',
    localUnrecorded: '本地/未记录',
    viewFile: '查看文件',
    setCurrent: '设为当前',
    source: '来源：',
    fileUrlAria: '新版本文件地址',
    fileUrlPlaceholder: '新版本文件地址（可选）',
    providerAria: '新版本厂商',
    providerPlaceholder: '厂商（可选）',
    promptAria: '新版本提示词',
    promptPlaceholder: '提示词/说明',
    addVersion: '新增版本',
    selectFirst: '请先选择素材',
    needInput: '请至少填写文件地址或提示词',
    versionAdded: '已追加新版本（旧版本保留）',
    versionFailed: '新增版本失败',
    switched: '已切换当前版本',
    switchFailed: '切换版本失败',
    loadFailed: '素材版本加载失败'
  },
  en: {
    title: 'Artifacts & versions',
    hint: 'New artifacts get a version automatically; adding a version never overwrites older ones',
    loading: 'Loading…',
    empty: 'No artifacts yet. Images, videos and audio you generate will appear here.',
    selectAria: 'Select an artifact',
    current: 'Current',
    history: 'Previous',
    localUnrecorded: 'Local / not recorded',
    viewFile: 'View file',
    setCurrent: 'Set as current',
    source: 'Sources: ',
    fileUrlAria: 'New version file URL',
    fileUrlPlaceholder: 'New version file URL (optional)',
    providerAria: 'New version provider',
    providerPlaceholder: 'Provider (optional)',
    promptAria: 'New version prompt',
    promptPlaceholder: 'Prompt / notes',
    addVersion: 'Add version',
    selectFirst: 'Select an artifact first',
    needInput: 'Add a file URL or a prompt',
    versionAdded: 'New version added (older versions kept)',
    versionFailed: 'Could not add the version',
    switched: 'Current version switched',
    switchFailed: 'Could not switch the version',
    loadFailed: 'Could not load artifact versions'
  }
};

/** E-02 素材来源与版本（项目级） */
const ArtifactsPanel: React.FC<{ projectId: number; onNotify?: (msg: string) => void }> = ({ projectId, onNotify }) => {
  const { lang } = useStudioUi();
  const zh = lang === 'zh';
  const s = TEXT[zh ? 'zh' : 'en'];
  const [artifacts, setArtifacts] = useState<Artifact[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<Artifact | null>(null);
  const [fileUrl, setFileUrl] = useState('');
  const [provider, setProvider] = useState('');
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = async (preferId?: number | null) => {
    try {
      const list = await fetchArtifacts(projectId);
      setArtifacts(list);
      const nextId = preferId || selectedId || list[0]?.id || null;
      setSelectedId(nextId);
      if (nextId) setDetail(await fetchArtifact(nextId));
      else setDetail(null);
    } catch (err: any) { onNotify?.(err?.message || s.loadFailed); }
    finally { setLoading(false); }
  };

  useEffect(() => { setSelectedId(null); setLoading(true); void load(null); }, [projectId]);

  const refresh = async () => { if (selectedId) setDetail(await fetchArtifact(selectedId)); };

  const addVersion = async () => {
    if (!selectedId) { onNotify?.(s.selectFirst); return; }
    if (!fileUrl.trim() && !prompt.trim()) { onNotify?.(s.needInput); return; }
    setBusy(true);
    try {
      await addArtifactVersion(selectedId, { fileUrl: fileUrl.trim() || null, prompt: prompt.trim(), provider: provider.trim() || null, adopt: true });
      onNotify?.(s.versionAdded);
      setFileUrl(''); setPrompt(''); setProvider('');
      await load(selectedId);
    } catch (err: any) { onNotify?.(err?.message || s.versionFailed); }
    finally { setBusy(false); }
  };

  const adopt = async (versionId: number) => {
    if (!selectedId) return;
    setBusy(true);
    try {
      await adoptArtifactVersion(versionId);
      onNotify?.(s.switched);
      await load(selectedId);
    } catch (err: any) { onNotify?.(err?.message || s.switchFailed); }
    finally { setBusy(false); }
  };

  return (
    <Card>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
        <span className="kb-label">{s.title}</span>
        <Chip>{artifacts.length}</Chip>
        <span className="kb-caption">{s.hint}</span>
      </div>
      {loading && <p className="kb-caption" style={{ margin: 0 }}>{s.loading}</p>}
      {!loading && artifacts.length === 0 && <p className="kb-caption" style={{ margin: 0 }}>{s.empty}</p>}
      {artifacts.length > 0 && (
        <>
          <Select aria-label={s.selectAria} style={{ height: 30, maxWidth: 420 }} value={selectedId || ''} onChange={(e) => { const id = Number(e.target.value) || null; setSelectedId(id); if (id) void fetchArtifact(id).then(setDetail).catch(() => {}); }}>
            {artifacts.map((a) => <option key={a.id} value={a.id}>{a.kind} · {a.title.slice(0, 44)}{zh ? `（当前 v${a.currentVersion}）` : ` (current v${a.currentVersion})`}</option>)}
          </Select>
          {detail && (
            <>
              <div style={{ marginTop: 8, display: 'grid', gap: 6 }}>
                {detail.versions.map((version) => (
                  <div key={version.id} style={{ borderTop: '1px solid var(--kb-line)', paddingTop: 6, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    <span className="kb-body" style={{ fontSize: 12.5 }}>v{version.version}</span>
                    <Chip tone={version.adopted ? 'ok' : 'neutral'} style={{ fontSize: 11 }}>{version.adopted ? s.current : s.history}</Chip>
                    <span className="kb-caption">{[version.provider, version.model].filter(Boolean).join(' / ') || s.localUnrecorded}</span>
                    {version.fileUrl && <a className="kb-caption" href={version.fileUrl} target="_blank" rel="noreferrer">{s.viewFile}</a>}
                    {!version.adopted && <Button size="sm" variant="ghost" loading={busy} style={{ height: 24, marginLeft: 'auto' }} onClick={() => adopt(version.id)}>{s.setCurrent}</Button>}
                    <div className="kb-caption" style={{ flexBasis: '100%' }}>{String(version.prompt || '').slice(0, 120)}</div>
                    {(version.links?.length ?? 0) > 0 && <div className="kb-caption" style={{ flexBasis: '100%' }}>{s.source}{(version.links || []).map((l) => `${l.refType}#${l.refId}`).join(zh ? '、' : ', ')}</div>}
                  </div>
                ))}
              </div>
              <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--kb-line)', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <TextField className="flex-1 min-w-[160px]" aria-label={s.fileUrlAria} style={{ height: 28 }} placeholder={s.fileUrlPlaceholder} value={fileUrl} onChange={(e) => setFileUrl(e.target.value)} />
                <TextField aria-label={s.providerAria} style={{ height: 28, width: 110 }} placeholder={s.providerPlaceholder} value={provider} onChange={(e) => setProvider(e.target.value)} />
                <TextField className="flex-1 min-w-[160px]" aria-label={s.promptAria} style={{ height: 28 }} placeholder={s.promptPlaceholder} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
                <Button size="sm" variant="tonal" loading={busy} style={{ height: 28 }} onClick={addVersion}>{s.addVersion}</Button>
              </div>
            </>
          )}
        </>
      )}
    </Card>
  );
};

export default ArtifactsPanel;
