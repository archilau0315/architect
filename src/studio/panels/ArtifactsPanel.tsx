import React, { useEffect, useState } from 'react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Chip from '../../ui/Chip';
import Select from '../../ui/Select';
import TextField from '../../ui/TextField';
import {
  Artifact,
  adoptArtifactVersion,
  addArtifactVersion,
  fetchArtifact,
  fetchArtifacts
} from '../api/studioClient';

/** E-02 素材来源与版本（项目级） */
const ArtifactsPanel: React.FC<{ projectId: number; onNotify?: (msg: string) => void }> = ({ projectId, onNotify }) => {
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
    } catch (err: any) { onNotify?.(err?.message || '素材版本加载失败'); }
    finally { setLoading(false); }
  };

  useEffect(() => { setSelectedId(null); setLoading(true); void load(null); }, [projectId]);

  const refresh = async () => { if (selectedId) setDetail(await fetchArtifact(selectedId)); };

  const addVersion = async () => {
    if (!selectedId) { onNotify?.('请先选择素材'); return; }
    if (!fileUrl.trim() && !prompt.trim()) { onNotify?.('请至少填写文件地址或提示词'); return; }
    setBusy(true);
    try {
      await addArtifactVersion(selectedId, { fileUrl: fileUrl.trim() || null, prompt: prompt.trim(), provider: provider.trim() || null, adopt: true });
      onNotify?.('已追加新版本（旧版本保留）');
      setFileUrl(''); setPrompt(''); setProvider('');
      await load(selectedId);
    } catch (err: any) { onNotify?.(err?.message || '新增版本失败'); }
    finally { setBusy(false); }
  };

  const adopt = async (versionId: number) => {
    if (!selectedId) return;
    setBusy(true);
    try {
      await adoptArtifactVersion(versionId);
      onNotify?.('已切换当前版本');
      await load(selectedId);
    } catch (err: any) { onNotify?.(err?.message || '切换版本失败'); }
    finally { setBusy(false); }
  };

  return (
    <Card>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
        <span className="kb-label">素材来源与版本</span>
        <Chip>{artifacts.length}</Chip>
        <span className="kb-caption">新素材自动补建版本；追加版本不覆盖旧版本</span>
      </div>
      {loading && <p className="kb-caption" style={{ margin: 0 }}>加载中…</p>}
      {!loading && artifacts.length === 0 && <p className="kb-caption" style={{ margin: 0 }}>还没有素材产物。生成图片/视频/音频后会出现在这里。</p>}
      {artifacts.length > 0 && (
        <>
          <Select aria-label="选择素材产物" style={{ height: 30, maxWidth: 420 }} value={selectedId || ''} onChange={(e) => { const id = Number(e.target.value) || null; setSelectedId(id); if (id) void fetchArtifact(id).then(setDetail).catch(() => {}); }}>
            {artifacts.map((a) => <option key={a.id} value={a.id}>{a.kind} · {a.title.slice(0, 44)}（当前 v{a.currentVersion}）</option>)}
          </Select>
          {detail && (
            <>
              <div style={{ marginTop: 8, display: 'grid', gap: 6 }}>
                {detail.versions.map((version) => (
                  <div key={version.id} style={{ borderTop: '1px solid var(--kb-line)', paddingTop: 6, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    <span className="kb-body" style={{ fontSize: 12.5 }}>v{version.version}</span>
                    <Chip tone={version.adopted ? 'ok' : 'neutral'} style={{ fontSize: 11 }}>{version.adopted ? '当前' : '历史'}</Chip>
                    <span className="kb-caption">{[version.provider, version.model].filter(Boolean).join(' / ') || '本地/未记录'}</span>
                    {version.fileUrl && <a className="kb-caption" href={version.fileUrl} target="_blank" rel="noreferrer">查看文件</a>}
                    {!version.adopted && <Button size="sm" variant="ghost" loading={busy} style={{ height: 24, marginLeft: 'auto' }} onClick={() => adopt(version.id)}>设为当前</Button>}
                    <div className="kb-caption" style={{ flexBasis: '100%' }}>{String(version.prompt || '').slice(0, 120)}</div>
                    {(version.links?.length ?? 0) > 0 && <div className="kb-caption" style={{ flexBasis: '100%' }}>来源：{(version.links || []).map((l) => `${l.refType}#${l.refId}`).join('、')}</div>}
                  </div>
                ))}
              </div>
              <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--kb-line)', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <TextField className="flex-1 min-w-[160px]" aria-label="新版本文件地址" style={{ height: 28 }} placeholder="新版本文件地址（可选）" value={fileUrl} onChange={(e) => setFileUrl(e.target.value)} />
                <TextField aria-label="新版本厂商" style={{ height: 28, width: 110 }} placeholder="厂商（可选）" value={provider} onChange={(e) => setProvider(e.target.value)} />
                <TextField className="flex-1 min-w-[160px]" aria-label="新版本提示词" style={{ height: 28 }} placeholder="提示词/说明" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
                <Button size="sm" variant="tonal" loading={busy} style={{ height: 28 }} onClick={addVersion}>新增版本</Button>
              </div>
            </>
          )}
        </>
      )}
    </Card>
  );
};

export default ArtifactsPanel;
