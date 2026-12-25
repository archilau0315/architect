import React, { useEffect, useState } from 'react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Select from '../../ui/Select';
import Textarea from '../../ui/Textarea';
import TextField from '../../ui/TextField';
import ConsentDialog from './ConsentDialog';
import { useStudioUi } from '../ui/theme';
import { ConsentDetails, Project, ProjectMedia, fetchMediaOperations, fetchProjectMedia, fetchProjectIgnored, clearProjectIgnored, generateMedia, generateVideoMedia, generateAudioMedia, MediaOperation } from '../api/studioClient';

/** 面板内固定文案，中英各一份 */
const TEXT = {
  zh: {
    title: 'AI 出图',
    hint: '草图转效果图 / 线稿上色 / 总平上色 / 鸟瞰 / 照片改造 / 高清；免费通道约 45 秒 1 张',
    type: '类型',
    textToImage: '文生图',
    reference: '参考图',
    none: '不使用',
    size: '尺寸',
    size16x9: '1024×576（16:9）',
    sizeSquare: '1024×1024（方图）',
    sizeFast: '512×384（快速）',
    count: '数量',
    count1: '1 张',
    count2: '2 张（分批）',
    count3: '3 张（分批）',
    promptLabel: '生成要求',
    promptPlaceholder: '例如：现代两层独立住宅，钢框架、木格栅、石材基座、坡屋顶，南向庭院，黄昏',
    channels: '实际通道：Agnes / Pollinations / 自有 Key，自动回退',
    generateImage: '生成图片',
    genImageAlt: '生成图片',
    restoreAll: '恢复全部',
    genImageRequired: '先写一句生成要求',
    genImageFailed: '生成失败',
    sitePlan: '现状地形图',
    aiVideo: 'AI 视频（Agnes 试用通道，较慢；免费图像通道不生成视频）',
    camera: '机位',
    aerial: '鸟瞰 24mm',
    street: '街景人视 35mm',
    interior: '室内 24mm',
    detail: '细节 85mm',
    duration: '时长',
    sec4: '4 秒',
    sec5: '5 秒',
    firstFrame: '首帧参考',
    videoPromptLabel: '视频要求',
    videoPromptPlaceholder: '例如：黄昏街道缓慢横移，展现坡屋顶与木格栅',
    videoHint: '单段 4–5 秒；首帧参考可选用效果图',
    generateVideo: '生成视频',
    genVideoRequired: '先写一句视频要求',
    genVideoFailed: '视频生成失败',
    restoreDone: '已恢复全部被忽略素材，重新打开画布会同步显示',
    restoreFailed: '恢复失败',
    aiAudio: 'AI 配乐（本地合成，免 Key，可离线）',
    mood: '氛围',
    moodCalm: '舒缓',
    moodWarm: '温暖',
    moodModern: '现代',
    sec15: '15 秒',
    sec30: '30 秒',
    sec60: '60 秒',
    notes: '备注',
    notesPlaceholder: '例如：开场舒缓，结尾渐强',
    audioHint: '输出 WAV；不是 AI 演唱，是环境和弦配乐',
    generateAudio: '生成配乐',
    genAudioFailed: '配乐生成失败',
    consentRecorded: '已记录同意，继续执行'
  },
  en: {
    title: 'AI Images',
    hint: 'Sketch to render / Line-art color / Plan color / Aerial view / Photo restyle / Upscale; free tier ≈45s per image',
    type: 'Type',
    textToImage: 'Text to image',
    reference: 'Reference',
    none: 'None',
    size: 'Size',
    size16x9: '1024×576 (16:9)',
    sizeSquare: '1024×1024 (Square)',
    sizeFast: '512×384 (Fast)',
    count: 'Count',
    count1: '1 image',
    count2: '2 images (batched)',
    count3: '3 images (batched)',
    promptLabel: 'Prompt',
    promptPlaceholder: 'e.g. modern two-story detached house, steel frame, timber screens, stone base, pitched roof, south courtyard, dusk',
    channels: 'Providers: Agnes / Pollinations / your own key, with automatic fallback',
    generateImage: 'Generate image',
    genImageAlt: 'Generated image',
    restoreAll: 'Restore all',
    genImageRequired: 'Please add a prompt first',
    genImageFailed: 'Generation failed',
    sitePlan: 'Existing site plan',
    aiVideo: 'AI Video (Agnes trial channel, slower; the free image channel does not produce video)',
    camera: 'Camera',
    aerial: 'Aerial 24mm',
    street: 'Street level 35mm',
    interior: 'Interior 24mm',
    detail: 'Detail 85mm',
    duration: 'Duration',
    sec4: '4s',
    sec5: '5s',
    firstFrame: 'First frame',
    videoPromptLabel: 'Video prompt',
    videoPromptPlaceholder: 'e.g. slow pan along a dusk street, revealing pitched roofs and timber screens',
    videoHint: '4–5s per clip; the first frame can be an existing render',
    generateVideo: 'Generate video',
    genVideoRequired: 'Please add a video prompt first',
    genVideoFailed: 'Video generation failed',
    restoreDone: 'All ignored items restored. Reopen the canvas to sync.',
    restoreFailed: 'Restore failed',
    aiAudio: 'AI Music (local synthesis, no key, works offline)',
    mood: 'Mood',
    moodCalm: 'Calm',
    moodWarm: 'Warm',
    moodModern: 'Modern',
    sec15: '15s',
    sec30: '30s',
    sec60: '60s',
    notes: 'Notes',
    notesPlaceholder: 'e.g. calm opening, building to a stronger ending',
    audioHint: 'Exports WAV; ambient chord music rather than AI vocals',
    generateAudio: 'Generate music',
    genAudioFailed: 'Music generation failed',
    consentRecorded: 'Consent recorded, continuing'
  }
};

/**
 * AI 出图面板：文生图 / 草图转效果图 / 线稿上色 / 总平上色 / 总平转鸟瞰 / 照片改造 / 高清
 */
const MediaPanel: React.FC<{ project: Project; onNotify?: (msg: string) => void }> = ({ project, onNotify }) => {
  const { lang } = useStudioUi();
  const zh = lang === 'zh';
  const s = TEXT[zh ? 'zh' : 'en'];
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
    ...(project.masterPlanUrl && !project.masterPlanMime?.includes('pdf') ? [{ url: project.masterPlanUrl, label: s.sitePlan }] : []),
    ...(project.sketches || []).map((sk, i) => ({ url: sk.url, label: zh ? `草图 ${i + 1}：${sk.name}` : `Sketch ${i + 1}: ${sk.name}` }))
  ];

  const run = async () => {
    if (!prompt.trim()) {
      onNotify?.(s.genImageRequired);
      return;
    }
    setBusy(true);
    try {
      const result = await generateMedia({ operation, prompt, referenceUrl: referenceUrl || undefined, size, n: Number(count), projectId: project.id });
      setResults(result.urls || []);
      fetchProjectMedia(project.id).then(setMedia).catch(() => {});
      onNotify?.(zh ? `已生成（${result.provider}）` : `Generated (${result.provider})`);
    } catch (err: any) {
      handleError(err, s.genImageFailed, () => { void run(); });
    } finally {
      setBusy(false);
    }
  };

  const runVideo = async () => {
    if (!videoPrompt.trim()) {
      onNotify?.(s.genVideoRequired);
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
      onNotify?.(zh ? `视频已生成（${result.provider}）` : `Video generated (${result.provider})`);
    } catch (err: any) {
      handleError(err, s.genVideoFailed, () => { void runVideo(); });
    } finally {
      setVideoBusy(false);
    }
  };

  const restoreIgnored = async () => {
    try {
      const urls = await clearProjectIgnored(project.id);
      setIgnored(urls);
      onNotify?.(s.restoreDone);
    } catch (err: any) {
      onNotify?.(err?.message || s.restoreFailed);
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
      onNotify?.(zh ? `配乐已生成（${result.provider}）` : `Music generated (${result.provider})`);
    } catch (err: any) {
      onNotify?.(err?.message || s.genAudioFailed);
    } finally {
      setAudioBusy(false);
    }
  };

  return (
    <Card>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
        <span className="kb-label">{s.title}</span>
        <span className="kb-caption">{s.hint}</span>
      </div>

      <div style={{ display: 'grid', gap: 10 }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 10 }}>
          <Select label={s.type} value={operation} onChange={(e) => setOperation(e.target.value)}>
            {operations.length === 0 && <option value="text-to-image">{s.textToImage}</option>}
            {operations.map((op) => <option key={op.key} value={op.key}>{op.label}</option>)}
          </Select>
          <Select label={s.reference} value={referenceUrl} onChange={(e) => setReferenceUrl(e.target.value)}>
            <option value="">{s.none}</option>
            {refs.map((ref) => <option key={ref.url} value={ref.url}>{ref.label}</option>)}
          </Select>
          <Select label={s.size} value={size} onChange={(e) => setSize(e.target.value)}>
            <option value="1024x576">{s.size16x9}</option>
            <option value="1024x1024">{s.sizeSquare}</option>
            <option value="512x384">{s.sizeFast}</option>
          </Select>
          <Select label={s.count} value={count} onChange={(e) => setCount(e.target.value)}>
            <option value="1">{s.count1}</option>
            <option value="2">{s.count2}</option>
            <option value="3">{s.count3}</option>
          </Select>
        </div>

        <Textarea
          label={s.promptLabel}
          style={{ height: 76, padding: 10, resize: 'vertical', lineHeight: 1.5 }}
          placeholder={s.promptPlaceholder}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
        />

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className="kb-caption">{s.channels}</span>
          <Button size="sm" loading={busy} style={{ marginLeft: 'auto' }} onClick={run}>{s.generateImage}</Button>
        </div>

        {ignored.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="kb-caption">{zh ? `已忽略 ${ignored.length} 个画布删除的素材` : `${ignored.length} item(s) ignored after canvas deletion`}</span>
            <Button size="sm" variant="ghost" onClick={restoreIgnored}>{s.restoreAll}</Button>
          </div>
        )}

        {media.length > 0 && (
          <div>
            <div className="kb-label" style={{ marginBottom: 6 }}>{zh ? `项目图片库（最近 ${media.length} 张）` : `Project media (latest ${media.length})`}</div>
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
                <img src={url} alt={s.genImageAlt} style={{ width: '100%', borderRadius: 8, border: '1px solid var(--kb-line)' }} />
              </a>
            ))}
          </div>
        )}
        <div style={{ borderTop: '1px solid var(--kb-line)', paddingTop: 10 }}>
          <div className="kb-label" style={{ marginBottom: 6 }}>{s.aiVideo}</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
            <Select label={s.camera} value={videoCamera} onChange={(e) => setVideoCamera(e.target.value)}>
              <option value="aerial">{s.aerial}</option>
              <option value="street">{s.street}</option>
              <option value="interior">{s.interior}</option>
              <option value="detail">{s.detail}</option>
            </Select>
            <Select label={s.duration} value={videoSeconds} onChange={(e) => setVideoSeconds(e.target.value)}>
              <option value="4">{s.sec4}</option>
              <option value="5">{s.sec5}</option>
            </Select>
            <Select label={s.firstFrame} value={videoRef} onChange={(e) => setVideoRef(e.target.value)}>
              <option value="">{s.none}</option>
              {refs.map((ref) => <option key={ref.url} value={ref.url}>{ref.label}</option>)}
              {media.filter((item) => item.operation !== 'video').slice(0, 6).map((item) => (
                <option key={item.id} value={item.url}>{item.operation} #{item.id}</option>
              ))}
            </Select>
          </div>
          <Textarea
            label={s.videoPromptLabel}
            className="mt-2"
            style={{ height: 64, padding: 10, resize: 'vertical', lineHeight: 1.5 }}
            placeholder={s.videoPromptPlaceholder}
            value={videoPrompt}
            onChange={(e) => setVideoPrompt(e.target.value)}
          />
          <div style={{ display: 'flex', gap: 8, marginTop: 8, alignItems: 'center' }}>
            <span className="kb-caption">{s.videoHint}</span>
            <Button size="sm" loading={videoBusy} style={{ marginLeft: 'auto' }} onClick={runVideo}>{s.generateVideo}</Button>
          </div>
          {videoUrl && (
            <video controls src={videoUrl} style={{ width: '100%', marginTop: 10, borderRadius: 8, border: '1px solid var(--kb-line)' }} />
          )}
        </div>

        <div style={{ borderTop: '1px solid var(--kb-line)', paddingTop: 10 }}>
          <div className="kb-label" style={{ marginBottom: 6 }}>{s.aiAudio}</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 2fr', gap: 10 }}>
            <Select label={s.mood} value={audioMood} onChange={(e) => setAudioMood(e.target.value)}>
              <option value="calm">{s.moodCalm}</option>
              <option value="warm">{s.moodWarm}</option>
              <option value="modern">{s.moodModern}</option>
            </Select>
            <Select label={s.duration} value={audioDuration} onChange={(e) => setAudioDuration(e.target.value)}>
              <option value="15">{s.sec15}</option>
              <option value="30">{s.sec30}</option>
              <option value="60">{s.sec60}</option>
            </Select>
            <TextField label={s.notes} value={audioPrompt} onChange={(e) => setAudioPrompt(e.target.value)} placeholder={s.notesPlaceholder} />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
            <span className="kb-caption">{s.audioHint}</span>
            <Button size="sm" loading={audioBusy} style={{ marginLeft: 'auto' }} onClick={runAudio}>{s.generateAudio}</Button>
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
          onNotify?.(s.consentRecorded);
          pending?.retry();
        }}
      />
    </Card>
  );
};

export default MediaPanel;
