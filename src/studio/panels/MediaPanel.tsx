import React, { useEffect, useState } from 'react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import { Project, ProjectMedia, fetchMediaOperations, fetchProjectMedia, generateMedia, MediaOperation } from '../api/studioClient';

/**
 * AI 出图面板：文生图 / 草图转效果图 / 线稿上色 / 总平上色 / 总平转鸟瞰 / 照片改造 / 高清
 */
const MediaPanel: React.FC<{ project: Project; onNotify?: (msg: string) => void }> = ({ project, onNotify }) => {
  const [operations, setOperations] = useState<MediaOperation[]>([]);
  const [operation, setOperation] = useState('text-to-image');
  const [prompt, setPrompt] = useState('');
  const [referenceUrl, setReferenceUrl] = useState('');
  const [size, setSize] = useState('1024x576');
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<string[]>([]);
  const [media, setMedia] = useState<ProjectMedia[]>([]);

  useEffect(() => {
    fetchMediaOperations().then(setOperations).catch(() => setOperations([]));
    fetchProjectMedia(project.id).then(setMedia).catch(() => setMedia([]));
  }, [project.id]);

  const refs: Array<{ url: string; label: string }> = [
    ...(project.masterPlanUrl && !project.masterPlanMime?.includes('pdf') ? [{ url: project.masterPlanUrl, label: '现状地形图' }] : []),
    ...(project.sketches || []).map((s, i) => ({ url: s.url, label: `草图 ${i + 1}：${s.name}` }))
  ];

  const run = async () => {
    if (!prompt.trim()) {
      onNotify?.('先写一句生成要求');
      return;
    }
    setBusy(true);
    try {
      const result = await generateMedia({ operation, prompt, referenceUrl: referenceUrl || undefined, size, n: 1, projectId: project.id });
      setResults(result.urls || []);
      fetchProjectMedia(project.id).then(setMedia).catch(() => {});
      onNotify?.(`已生成（${result.provider}）`);
    } catch (err: any) {
      onNotify?.(err?.message || '生成失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
        <span className="kb-label">AI 出图</span>
        <span className="kb-caption">草图转效果图 / 线稿上色 / 总平上色 / 鸟瞰 / 照片改造 / 高清；免费通道约 45 秒 1 张</span>
      </div>

      <div style={{ display: 'grid', gap: 10 }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
          <label className="kb-field">
            <span className="kb-field__label">类型</span>
            <select className="kb-input" value={operation} onChange={(e) => setOperation(e.target.value)}>
              {operations.length === 0 && <option value="text-to-image">文生图</option>}
              {operations.map((op) => <option key={op.key} value={op.key}>{op.label}</option>)}
            </select>
          </label>
          <label className="kb-field">
            <span className="kb-field__label">参考图</span>
            <select className="kb-input" value={referenceUrl} onChange={(e) => setReferenceUrl(e.target.value)}>
              <option value="">不使用</option>
              {refs.map((ref) => <option key={ref.url} value={ref.url}>{ref.label}</option>)}
            </select>
          </label>
          <label className="kb-field">
            <span className="kb-field__label">尺寸</span>
            <select className="kb-input" value={size} onChange={(e) => setSize(e.target.value)}>
              <option value="1024x576">1024×576（16:9）</option>
              <option value="1024x1024">1024×1024（方图）</option>
              <option value="512x384">512×384（快速）</option>
            </select>
          </label>
        </div>

        <label className="kb-field">
          <span className="kb-field__label">生成要求</span>
          <textarea
            className="kb-input"
            style={{ height: 76, padding: 10, resize: 'vertical', lineHeight: 1.5 }}
            placeholder="例如：现代两层独立住宅，钢框架、木格栅、石材基座、坡屋顶，南向庭院，黄昏"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
          />
        </label>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className="kb-caption">实际通道：Agnes / Pollinations / 自有 Key，自动回退</span>
          <Button size="sm" loading={busy} style={{ marginLeft: 'auto' }} onClick={run}>生成图片</Button>
        </div>

        {media.length > 0 && (
          <div>
            <div className="kb-label" style={{ marginBottom: 6 }}>项目图片库（最近 {media.length} 张）</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
              {media.slice(0, 6).map((item) => (
                <a key={item.id} href={item.url} target="_blank" rel="noreferrer" title={item.prompt || ''}>
                  <img src={item.url} alt={item.operation} style={{ width: '100%', borderRadius: 8, border: '1px solid var(--kb-line)' }} />
                </a>
              ))}
            </div>
          </div>
        )}

        {results.length > 0 && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
            {results.map((url) => (
              <a key={url} href={url} target="_blank" rel="noreferrer" style={{ display: 'block' }}>
                <img src={url} alt="生成图片" style={{ width: '100%', borderRadius: 8, border: '1px solid var(--kb-line)' }} />
              </a>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
};

export default MediaPanel;
