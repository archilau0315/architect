import React, { useEffect, useState } from 'react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import ConsentDialog from './ConsentDialog';
import { ConsentDetails, Project, ProjectMedia, fetchMediaOperations, fetchProjectMedia, fetchProjectIgnored, clearProjectIgnored, generateMedia, generateVideoMedia, generateAudioMedia, MediaOperation } from '../api/studioClient';

/**
 * AI 出图面板：文生图 / 草图转效果图 / 线稿上色 / 总平上色 / 总平转鸟瞰 / 照片改造 / 高清
 */
const MediaPanel: React.FC<{ project: Project; onNotify?: (msg: string) => void }> = ({ project, onNotify }) => {
  const [operations, setOperations] = useState<MediaOperation[]>([]);
  const [operation, setOperation] = useState('text-to-image');
  const [prompt, setPrompt] = useState('');
  const [referenceUrl, setReferenceUrl] = useState('');
  const [size, setSize] = useState('1024x576');
  const [count, setCount] = useState('1');
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<string[]>([]);
  const [media, setMedia] = useState<ProjectMedia[]>([]);
  const [ignored, setIgnored] = useState<string[]>([]);
  const [videoPrompt, setVideoPrompt] = useState('');
  const [videoRef, setVideoRef] = useState('');
  const [videoSeconds, setVideoSeconds] = useState('4');
  const [videoCamera, setVideoCamera] = useState('street');
  const [videoBusy, setVideoBusy] = useState(false);
  const [videoUrl, setVideoUrl] = useState('');
  const [audioMood, setAudioMood] = useState('calm');
  const [audioDuration, setAudioDuration] = useState('15');
  const [audioPrompt, setAudioPrompt] = useState('');
  const [audioBusy, setAudioBusy] = useState(false);
  const [audioUrl, setAudioUrl] = useState('');
  const [consent, setConsent] = useState<{ details: ConsentDetails; retry: () => void } | null>(null);

  const handleError = (err: any, fallback: string, retry: () => void) => {
    if (err?.code === 'CONSENT_REQUIRED' && err?.details?.required) {
      setConsent({ details: err.details, retry });
      return;
    }
    onNotify?.(err?.message || fallback);
  };

  useEffect(() => {
    fetchMediaOperations().then(setOperations).catch(() => setOperations([]));
    fetchProjectMedia(project.id).then(setMedia).catch(() => setMedia([]));
    fetchProjectIgnored(project.id).then(setIgnored).catch(() => setIgnored([]));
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
      const result = await generateMedia({ operation, prompt, referenceUrl: referenceUrl || undefined, size, n: Number(count), projectId: project.id });
      setResults(result.urls || []);
      fetchProjectMedia(project.id).then(setMedia).catch(() => {});
      onNotify?.(`已生成（${result.provider}）`);
    } catch (err: any) {
      handleError(err, '生成失败', () => { void run(); });
    } finally {
      setBusy(false);
    }
  };

  const runVideo = async () => {
    if (!videoPrompt.trim()) {
      onNotify?.('先写一句视频要求');
      return;
    }
    setVideoBusy(true);
    try {
      const result = await generateVideoMedia({
        prompt: videoPrompt,
        referenceUrl: videoRef || undefined,
        seconds: Number(videoSeconds),
        camera: videoCamera,
        projectId: project.id
      });
      setVideoUrl(result.url);
      fetchProjectMedia(project.id).then(setMedia).catch(() => {});
      onNotify?.(`视频已生成（${result.provider}）`);
    } catch (err: any) {
      handleError(err, '视频生成失败', () => { void runVideo(); });
    } finally {
      setVideoBusy(false);
    }
  };

  const restoreIgnored = async () => {
    try {
      const urls = await clearProjectIgnored(project.id);
      setIgnored(urls);
      onNotify?.('已恢复全部被忽略素材，重新打开画布会同步显示');
    } catch (err: any) {
      onNotify?.(err?.message || '恢复失败');
    }
  };

  const runAudio = async () => {
    setAudioBusy(true);
    try {
      const result = await generateAudioMedia({
        mood: audioMood,
        duration: Number(audioDuration),
        prompt: audioPrompt,
        projectId: project.id
      });
      setAudioUrl(result.url);
      fetchProjectMedia(project.id).then(setMedia).catch(() => {});
      onNotify?.(`配乐已生成（${result.provider}）`);
    } catch (err: any) {
      onNotify?.(err?.message || '配乐生成失败');
    } finally {
      setAudioBusy(false);
    }
  };

  return (
    <Card>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
        <span className="kb-label">AI 出图</span>
        <span className="kb-caption">草图转效果图 / 线稿上色 / 总平上色 / 鸟瞰 / 照片改造 / 高清；免费通道约 45 秒 1 张</span>
      </div>

      <div style={{ display: 'grid', gap: 10 }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 10 }}>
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
          <label className="kb-field">
            <span className="kb-field__label">数量</span>
            <select className="kb-input" value={count} onChange={(e) => setCount(e.target.value)}>
              <option value="1">1 张</option>
              <option value="2">2 张（分批）</option>
              <option value="3">3 张（分批）</option>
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

        {ignored.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="kb-caption">已忽略 {ignored.length} 个画布删除的素材</span>
            <Button size="sm" variant="ghost" onClick={restoreIgnored}>恢复全部</Button>
          </div>
        )}

        {media.length > 0 && (
          <div>
            <div className="kb-label" style={{ marginBottom: 6 }}>项目图片库（最近 {media.length} 张）</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
              {media.slice(0, 6).map((item) => (
                <a key={item.id} href={item.url} target="_blank" rel="noreferrer" title={item.prompt || ''}>
                  {item.operation === 'audio' ? (
                    <audio controls src={item.url} style={{ width: '100%' }} />
                  ) : item.operation === 'video' ? (
                    <video controls src={item.url} style={{ width: '100%', borderRadius: 8, border: '1px solid var(--kb-line)' }} />
                  ) : (
                    <img src={item.url} alt={item.operation} style={{ width: '100%', borderRadius: 8, border: '1px solid var(--kb-line)' }} />
                  )}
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
        <div style={{ borderTop: '1px solid var(--kb-line)', paddingTop: 10 }}>
          <div className="kb-label" style={{ marginBottom: 6 }}>AI 视频（Agnes 试用通道，较慢；免费图像通道不生成视频）</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
            <label className="kb-field">
              <span className="kb-field__label">机位</span>
              <select className="kb-input" value={videoCamera} onChange={(e) => setVideoCamera(e.target.value)}>
                <option value="aerial">鸟瞰 24mm</option>
                <option value="street">街景人视 35mm</option>
                <option value="interior">室内 24mm</option>
                <option value="detail">细节 85mm</option>
              </select>
            </label>
            <label className="kb-field">
              <span className="kb-field__label">时长</span>
              <select className="kb-input" value={videoSeconds} onChange={(e) => setVideoSeconds(e.target.value)}>
                <option value="4">4 秒</option>
                <option value="5">5 秒</option>
              </select>
            </label>
            <label className="kb-field">
              <span className="kb-field__label">首帧参考</span>
              <select className="kb-input" value={videoRef} onChange={(e) => setVideoRef(e.target.value)}>
                <option value="">不使用</option>
                {refs.map((ref) => <option key={ref.url} value={ref.url}>{ref.label}</option>)}
                {media.filter((item) => item.operation !== 'video').slice(0, 6).map((item) => (
                  <option key={item.id} value={item.url}>{item.operation} #{item.id}</option>
                ))}
              </select>
            </label>
          </div>
          <label className="kb-field" style={{ marginTop: 8 }}>
            <span className="kb-field__label">视频要求</span>
            <textarea
              className="kb-input"
              style={{ height: 64, padding: 10, resize: 'vertical', lineHeight: 1.5 }}
              placeholder="例如：黄昏街道缓慢横移，展现坡屋顶与木格栅"
              value={videoPrompt}
              onChange={(e) => setVideoPrompt(e.target.value)}
            />
          </label>
          <div style={{ display: 'flex', gap: 8, marginTop: 8, alignItems: 'center' }}>
            <span className="kb-caption">单段 4–5 秒；首帧参考可选用效果图</span>
            <Button size="sm" loading={videoBusy} style={{ marginLeft: 'auto' }} onClick={runVideo}>生成视频</Button>
          </div>
          {videoUrl && (
            <video controls src={videoUrl} style={{ width: '100%', marginTop: 10, borderRadius: 8, border: '1px solid var(--kb-line)' }} />
          )}
        </div>

        <div style={{ borderTop: '1px solid var(--kb-line)', paddingTop: 10 }}>
          <div className="kb-label" style={{ marginBottom: 6 }}>AI 配乐（本地合成，免 Key，可离线）</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 2fr', gap: 10 }}>
            <label className="kb-field">
              <span className="kb-field__label">氛围</span>
              <select className="kb-input" value={audioMood} onChange={(e) => setAudioMood(e.target.value)}>
                <option value="calm">舒缓</option>
                <option value="warm">温暖</option>
                <option value="modern">现代</option>
              </select>
            </label>
            <label className="kb-field">
              <span className="kb-field__label">时长</span>
              <select className="kb-input" value={audioDuration} onChange={(e) => setAudioDuration(e.target.value)}>
                <option value="15">15 秒</option>
                <option value="30">30 秒</option>
                <option value="60">60 秒</option>
              </select>
            </label>
            <label className="kb-field">
              <span className="kb-field__label">备注</span>
              <input className="kb-input" value={audioPrompt} onChange={(e) => setAudioPrompt(e.target.value)} placeholder="例如：开场舒缓，结尾渐强" />
            </label>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
            <span className="kb-caption">输出 WAV；不是 AI 演唱，是环境和弦配乐</span>
            <Button size="sm" loading={audioBusy} style={{ marginLeft: 'auto' }} onClick={runAudio}>生成配乐</Button>
          </div>
          {audioUrl && <audio controls src={audioUrl} style={{ width: '100%', marginTop: 8 }} />}
        </div>
      </div>
      <ConsentDialog
        open={Boolean(consent)}
        details={consent?.details || null}
        projectId={project.id}
        onClose={() => setConsent(null)}
        onGranted={() => {
          const pending = consent;
          setConsent(null);
          onNotify?.('已记录同意，继续执行');
          pending?.retry();
        }}
      />
    </Card>
  );
};

export default MediaPanel;
