/**
 * Studio BFF 客户端
 * 约定：身份使用现有会话（X-Session-Token），密钥与任务全部经服务端处理。
 */
import { currentLang } from '../ui/theme';

const SESSION_KEY = 'architect-invite-session';

export type Capability = 'chat' | 'vision' | 'image' | 'video';

export interface StudioModel {
  id: string;
  label: string;
  capabilities: Capability[];
}

export interface KeyStatus {
  configured: boolean;
  hint?: string;
  status?: string;
}

export interface StudioProvider {
  key: string;
  name: string;
  protocol: string;
  baseUrl: string;
  isBuiltin: boolean;
  platform?: boolean;
  modelsSource?: 'live' | 'catalog';
  docsUrl?: string | null;
  models: StudioModel[];
  keyStatus: KeyStatus;
}

export interface StudioJob {
  jobId: string;
  type: string;
  providerKey?: string;
  model?: string;
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
  progress: number;
  output?: {
    text?: string;
    images?: Array<{ url?: string | null; b64?: string | null }>;
    videos?: Array<{ url?: string }>;
    files?: Array<{ url: string; kind: string }>;
  } | null;
  usage?: { promptTokens?: number; completionTokens?: number; totalTokens?: number } | null;
  error?: { code: string; message: string } | null;
  createdAt?: string;
  /** 变体组：同组图片可并排对比；为空表示这张图暂时没有其他版本 */
  variantGroupId?: string | null;
  parentJobId?: string | null;
}

export class StudioError extends Error {
  code: string;
  details?: any;
  constructor(code: string, message: string, details?: any) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

const isDev = () =>
  window.location.hostname === 'localhost' ||
  window.location.hostname === '127.0.0.1' ||
  window.location.port === '3000';

const apiBase = () => {
  // 桌面客户端由 preload 注入线上地址；网页版保持原有判断
  const override = typeof window !== 'undefined' ? window.__KBIT_API_BASE__ : undefined;
  if (override) return override;
  return isDev() ? '/aitools/architect' : 'https://api.kbitai.com.cn';
};

export const getSessionToken = (): string => {
  const raw = localStorage.getItem(SESSION_KEY);
  if (!raw) return '';
  try {
    return btoa(unescape(encodeURIComponent(raw)));
  } catch {
    return '';
  }
};

/** 开发阶段免登录：没有会话时用固定占位令牌，后端仅在 DEV_NO_AUTH=true 时接受 */
const DEV_TOKEN = 'dev-local';
export const requestToken = (): string => getSessionToken() || DEV_TOKEN;

async function request<T>(path: string, options: RequestInit = {}, consentRetry = false): Promise<T> {
  const token = requestToken();
  const zh = currentLang() === 'zh';

  let response: Response;
  try {
    response = await fetch(`${apiBase()}${path}`, {
      ...options,
      // 关掉条件请求：304 会让 response.ok 为 false，导致任务轮询兜底静默失效（表现为一直转圈）
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        'X-Session-Token': token,
        ...(options.headers || {})
      }
    });
  } catch {
    throw new StudioError(
      'NETWORK_ERROR',
      zh ? '无法连接后端，请先运行 启动.bat（后端 3001）' : 'Cannot reach the backend. Start the local server first (port 3001)'
    );
  }

  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const error = data?.error;
    // 统一同意接管：428 且带项目上下文时，交给全局 ConsentGate 弹窗；同意后自动重试一次
    if (
      response.status === 428 &&
      error?.code === 'CONSENT_REQUIRED' &&
      error?.details?.required &&
      error?.details?.projectId &&
      !consentRetry &&
      typeof window !== 'undefined' &&
      (window as any).__studioConsentReady
    ) {
      const granted = await new Promise<boolean>((resolve) => {
        window.dispatchEvent(new CustomEvent('studio:consent-required', { detail: { details: error.details, resolve } }));
      });
      if (granted) return request<T>(path, options, true);
    }
    throw new StudioError(
      error?.code || 'REQUEST_FAILED',
      error?.message || (zh ? `请求失败（${response.status}）` : `Request failed (${response.status})`),
      error?.details
    );
  }
  return (data || {}) as T;
}

// ---------- 厂商与密钥 ----------

export async function fetchProviders(): Promise<StudioProvider[]> {
  const data = await request<{ providers: StudioProvider[] }>('/api/providers');
  return data.providers || [];
}

/** 用当前厂商的 Key 拉取上游模型清单 */
export async function refreshProviderModels(providerKey: string) {
  return request<{ models: StudioModel[]; count: number; source: string }>(
    `/api/providers/${providerKey}/refresh-models`,
    { method: 'POST' }
  );
}

export async function saveKey(providerKey: string, apiKey: string, label?: string) {
  return request<{ success: boolean; hint: string }>('/api/keys', {
    method: 'POST',
    body: JSON.stringify({ providerKey, apiKey, label })
  });
}

export async function testKey(providerKey: string) {
  return request<{ success: boolean; modelCount: number; sample: string[] }>(`/api/keys/${providerKey}/test`, {
    method: 'POST'
  });
}

export async function deleteKey(providerKey: string) {
  return request<{ success: boolean }>(`/api/keys/${providerKey}`, { method: 'DELETE' });
}

export async function createCustomProvider(payload: {
  name: string;
  baseUrl: string;
  models: Array<string | { id: string; label?: string; capabilities?: Capability[] }>;
}) {
  return request<{ provider: StudioProvider }>('/api/providers/custom', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

// ---------- 任务 ----------

export async function createJob(payload: {
  type: 'chat' | 'image' | 'video' | 'ppt' | 'html' | 'video_merge' | 'knowledge_import' | 'redraw';
  providerKey: string;
  model: string;
  input: Record<string, unknown>;
}): Promise<{ jobId: string }> {
  return request<{ jobId: string }>('/api/jobs', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export async function getJob(jobId: string): Promise<StudioJob> {
  const data = await request<{ job: StudioJob }>(`/api/jobs/${jobId}`);
  return data.job;
}

export async function listJobs(limit = 10): Promise<StudioJob[]> {
  const data = await request<{ jobs: StudioJob[] }>(`/api/jobs?limit=${limit}`);
  return data.jobs || [];
}

// ---------- 变体对比（E4） ----------

/** diff.ok=true：pixelDiff 为 0-100 像素差异（越大差得越多），structureScore 为 0-100 结构相似度（null=画面太均匀无法比） */
export type VariantDiff =
  | { ok: true; pixelDiff: number; structureScore: number | null; baseline?: boolean; note?: string }
  | { ok: false; reason: string; note?: string };

export interface VariantItem {
  jobId: string;
  parentJobId?: string | null;
  caption: string;
  status?: string;
  createdAt?: string;
  imageUrl?: string | null;
  diff: VariantDiff;
}

export interface VariantGroup {
  groupId: string;
  baselineJobId: string;
  baselineInScope?: boolean;
  variants: VariantItem[];
  /** 后端给的口径声明：只用于方案方向比较，不能当工程校核依据 */
  note: string;
}

/** 取同组变体；baseline 指定基准版本，ids 只取指定几张（最多 4 张） */
export async function fetchVariants(
  groupId: string,
  opts: { baseline?: string; ids?: string[] } = {}
): Promise<VariantGroup> {
  const params = new URLSearchParams();
  if (opts.baseline) params.set('baseline', opts.baseline);
  if (opts.ids && opts.ids.length > 0) params.set('ids', opts.ids.join(','));
  const suffix = params.toString() ? `?${params.toString()}` : '';
  return request<VariantGroup>(`/api/jobs/variants/${encodeURIComponent(groupId)}${suffix}`);
}

const JOB_ERROR_HINTS: Record<'zh' | 'en', Record<string, string>> = {
  zh: {
    EMPTY_OUTPUT: '模型没有返回内容，可重试或换一个模型',
    KEY_NOT_CONFIGURED: '请先在「模型」页为该厂商配置 Key',
    NO_MODEL: '没有可用的对话模型，请先配置 Key',
    PROVIDER_NOT_FOUND: '模型厂商不存在，请检查配置',
    RATE_LIMIT: '模型限流，稍后重试',
    QUOTA_EXCEEDED: '模型额度不足，请检查 Key 余额',
    NETWORK_ERROR: '无法连接后端，请运行「启动.bat」',
    PATH_NOT_FOUND: '目录不存在，请重新选择',
    PATH_NOT_ALLOWED: '目录不在允许范围内',
    LOCAL_FS_DISABLED: '本地目录功能仅限本机使用',
    // 免费视频通道：排队/限流是常态，给出能照做的动作，而不是一句“失败”
    AGNES_VIDEO_QUEUE_FULL: '免费视频排队已满，已自动等待重试仍未排上，请过几分钟再试一次',
    AGNES_RATE_LIMITED: '免费通道请求太频繁，等一会儿再试',
    AGNES_BUSY: '免费通道繁忙，稍后重试',
    AGNES_TIMEOUT: '免费通道响应超时，稍后重试',
    AGNES_AUTH_FAILED: '免费通道鉴权失败，请联系管理员',
    AGNES_UPSTREAM_ERROR: '免费通道调用失败，稍后重试',
    AGNES_EMPTY_RESULT: '免费通道没有返回视频任务，稍后重试',
    VIDEO_FRAME_REQUIRED: '首尾帧模式至少要接一张首帧或尾帧图片',
    MODEL_NOT_ALLOWED: '该视频模型不在免费通道白名单内，请换一个'
  },
  en: {
    EMPTY_OUTPUT: 'The model returned nothing. Retry or pick another model',
    KEY_NOT_CONFIGURED: 'Add an API key for this provider on the Models page',
    NO_MODEL: 'No chat model available. Add an API key first',
    PROVIDER_NOT_FOUND: 'Provider not found. Check your settings',
    RATE_LIMIT: 'Rate limited by the model. Try again in a moment',
    QUOTA_EXCEEDED: 'Quota exceeded. Check the key balance',
    NETWORK_ERROR: 'Cannot reach the backend. Start the local server first',
    PATH_NOT_FOUND: 'Folder not found. Select another one',
    PATH_NOT_ALLOWED: 'That folder is outside the allowed scope',
    LOCAL_FS_DISABLED: 'Local folders are available on this machine only',
    AGNES_VIDEO_QUEUE_FULL: 'The free video queue is full and the automatic retries gave up. Try again in a few minutes',
    AGNES_RATE_LIMITED: 'Too many requests on the free channel. Wait a moment and retry',
    AGNES_BUSY: 'The free channel is busy. Try again shortly',
    AGNES_TIMEOUT: 'The free channel timed out. Try again shortly',
    AGNES_AUTH_FAILED: 'Free channel authentication failed. Contact your administrator',
    AGNES_UPSTREAM_ERROR: 'The free channel call failed. Try again shortly',
    AGNES_EMPTY_RESULT: 'The free channel returned no video job. Try again shortly',
    VIDEO_FRAME_REQUIRED: 'First/frame mode needs at least one first or last frame image',
    MODEL_NOT_ALLOWED: 'This video model is not on the free channel allowlist. Pick another one'
  }
};

const jobHints = (): Record<string, string> => JOB_ERROR_HINTS[currentLang() === 'zh' ? 'zh' : 'en'];

export function describeJobError(job: StudioJob): string {
  const code = job.error?.code || '';
  return jobHints()[code] || job.error?.message || '';
}

export function describeError(err: any): string {
  const code = err?.code || '';
  return jobHints()[code] || err?.message || (currentLang() === 'zh' ? '操作失败' : 'Something went wrong');
}

/** 取消任务：排队中立即取消，执行中在下一个检查点停止 */
export async function cancelJob(jobId: string) {
  return request<{ success: boolean; status: string }>(`/api/jobs/${jobId}/cancel`, { method: 'POST' });
}

/** 重试失败或已取消的任务 */
export async function retryJob(jobId: string) {
  return request<{ success: boolean; status: string }>(`/api/jobs/${jobId}/retry`, { method: 'POST' });
}

/** 订阅任务进度（SSE 不支持自定义头，token 走 query） */
export function openJobStream(jobId: string, handlers: {
  onProgress?: (job: Partial<StudioJob>) => void;
  onDone?: (job: Partial<StudioJob>) => void;
  onFailed?: (job: Partial<StudioJob>) => void;
}): () => void {
  const url = `${apiBase()}/api/jobs/${jobId}/stream?sessionToken=${encodeURIComponent(getSessionToken())}`;
  const source = new EventSource(url);

  source.addEventListener('snapshot', (event) => {
    handlers.onProgress?.(JSON.parse((event as MessageEvent).data));
  });
  source.addEventListener('progress', (event) => {
    handlers.onProgress?.(JSON.parse((event as MessageEvent).data));
  });
  source.addEventListener('done', (event) => {
    handlers.onDone?.(JSON.parse((event as MessageEvent).data));
    source.close();
  });
  source.addEventListener('failed', (event) => {
    handlers.onFailed?.(JSON.parse((event as MessageEvent).data));
    source.close();
  });
  source.onerror = () => {
    // 连接异常时交由调用方轮询兜底
    source.close();
  };

  return () => source.close();
}

// ---------- 画布快照 ----------

export async function saveDocument(payload: { id?: number; title: string; snapshot: unknown; projectId?: number }) {
  return request<{ success: boolean; id: number }>('/api/studio/documents', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export async function getDocument(id: number) {
  const data = await request<{ document: { id: number; title: string; snapshot: any; updatedAt: string } }>(
    `/api/studio/documents/${id}`
  );
  return data.document;
}

export async function listDocuments(projectId?: number | null) {
  const suffix = projectId ? `?projectId=${projectId}` : '';
  const data = await request<{ documents: Array<{ id: number; title: string; updated_at: string }> }>(
    `/api/studio/documents${suffix}`
  );
  return data.documents || [];
}

// ---------- Key 用量与告警 ----------

export interface KeyUsagePoint { day: string; requests: number; errors: number; tokens: number }

export interface KeyUsageLimit {
  dailyTokens: number;
  dailyRequests: number;
  errorRatePct: number;
  alertsEnabled: boolean;
}

export interface KeyUsageItem {
  keyId: number;
  providerKey: string;
  hint?: string;
  status?: string;
  requests: number;
  errors: number;
  tokens: number;
  lastUsedAt?: string;
  limits: KeyUsageLimit;
  series: KeyUsagePoint[];
}

export interface KeyAlert {
  id: number;
  keyId: number;
  providerKey: string;
  level: 'warn' | 'critical';
  kind: string;
  message: string;
  day: string;
  acknowledged: boolean;
  createdAt: string;
}

export async function fetchKeyUsage(): Promise<{ keys: KeyUsageItem[]; alerts: KeyAlert[] }> {
  return request<{ keys: KeyUsageItem[]; alerts: KeyAlert[] }>('/api/keys/usage/summary');
}

export async function saveKeyLimits(payload: { keyId: number } & KeyUsageLimit) {
  return request<{ success: boolean }>('/api/keys/usage/limits', {
    method: 'PUT',
    body: JSON.stringify(payload)
  });
}

export async function ackKeyAlert(alertId: number) {
  return request<{ success: boolean }>(`/api/keys/usage/alerts/${alertId}/ack`, { method: 'POST' });
}

// ---------- 知识库 ----------

export interface KnowledgeSource {
  id: number;
  name: string;
  kind: string;
  mime?: string | null;
  sizeBytes: number;
  status: string;
  error?: string | null;
  chunkCount: number;
  createdAt: string;
}

export interface KnowledgeChunk {
  id: number;
  seq: number;
  content: string;
  tokens: number;
}

export interface KnowledgeAsset {
  id: number;
  name: string;
  mime?: string | null;
  sizeBytes: number;
  caption?: string | null;
}

export interface KnowledgeSearchHit {
  id: number;
  sourceId: number;
  sourceName: string;
  seq: number;
  content: string;
  score: number;
  citation?: { sourceId: number; sourceName: string; chunkId: number; seq: number };
}

export interface KnowledgeSkill {
  id: number;
  name: string;
  kind: string;
  content: string;
  enabled: boolean;
  triggerKind?: string | null;
  roleKey?: string | null;
  rules?: Array<{ type: string; value: string | number; message?: string }>;
  status?: string;
  version?: number;
  usageCount?: number;
  passCount?: number;
  updatedAt: string;
}

/** 上传图片到可复用资产目录，返回公网可访问地址（参考图 / 识图用）
 *  优先走持久目录 /api/upload/asset；部分环境（线上旧版本）还没有这个路由，退回老的 /api/upload/image。
 *  探明过一次就记住，之后不再重复撞 404 */
export async function uploadImageAsset(dataUrl: string) {
  const token = requestToken();
  const zh = currentLang() === 'zh';
  const ENDPOINT_KEY = 'studio-upload-endpoint';
  const preferred = localStorage.getItem(ENDPOINT_KEY);
  // 线上后端还没发 /asset 这一版时，开发环境先去走肯定存在的 /image，控制台不再冒 404
  const fallbackOrder = import.meta.env.DEV
    ? ['/api/upload/image', '/api/upload/asset']
    : ['/api/upload/asset', '/api/upload/image'];
  const endpoints = preferred ? [preferred] : fallbackOrder;
  let message = zh ? '图片上传失败' : 'Image upload failed';

  for (const endpoint of endpoints) {
    const response = await fetch(`${apiBase()}${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Session-Token': token },
      body: JSON.stringify({ data: dataUrl })
    });
    const data = await response.json().catch(() => null);
    if (response.ok) {
      const url = String(data?.url || '');
      if (url) {
        localStorage.setItem(ENDPOINT_KEY, endpoint);
        return url;
      }
    }
    message =
      data?.error?.message ||
      data?.error ||
      (zh ? `图片上传失败（${response.status}）` : `Image upload failed (${response.status})`);
    if (response.status !== 404) break;
  }
  throw new StudioError('UPLOAD_FAILED', message);
}

export async function uploadKnowledgeFile(file: File, projectId?: number | null) {
  const token = requestToken();
  const form = new FormData();
  form.append('file', file);
  if (projectId) form.append('projectId', String(projectId));
  const response = await fetch(`${apiBase()}/api/knowledge/upload`, {
    method: 'POST',
    headers: { 'X-Session-Token': token },
    body: form
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new StudioError(
      data?.error?.code || 'UPLOAD_FAILED',
      data?.error?.message || (currentLang() === 'zh' ? `上传失败（${response.status}）` : `Upload failed (${response.status})`)
    );
  }
  return data as { id: number; duplicate: boolean; chunkCount: number | null; chars?: number; pages?: number };
}

/** 一批图片一次上传，后端建成一个图集，图名取文件名 */
export async function uploadKnowledgeImages(files: File[], projectId?: number | null) {
  const token = requestToken();
  const form = new FormData();
  files.forEach((file) => form.append('files', file, file.name));
  if (projectId) form.append('projectId', String(projectId));
  const response = await fetch(`${apiBase()}/api/knowledge/upload-images`, {
    method: 'POST',
    headers: { 'X-Session-Token': token },
    body: form
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new StudioError(
      data?.error?.code || 'UPLOAD_FAILED',
      data?.error?.message || (currentLang() === 'zh' ? `图片上传失败（${response.status}）` : `Image upload failed (${response.status})`)
    );
  }
  return data as { id: number; count: number };
}

export async function fetchKnowledgeSources(projectId?: number | null) {
  const suffix = projectId ? `?projectId=${projectId}` : '';
  const data = await request<{ sources: KnowledgeSource[] }>(`/api/knowledge/sources${suffix}`);
  return data.sources || [];
}

export async function getKnowledgeSource(id: number) {
  return request<{
    source: KnowledgeSource;
    chunks: KnowledgeChunk[];
    assets: Array<{ id: number; name: string; mime: string; sizeBytes: number; caption: string | null }>;
  }>(`/api/knowledge/sources/${id}`);
}

export function knowledgeAssetUrl(id: number) {
  const token = requestToken();
  return `${apiBase()}/api/knowledge/assets/${id}/file?sessionToken=${encodeURIComponent(token)}`;
}

export async function deleteKnowledgeSource(id: number) {
  return request<{ success: boolean }>(`/api/knowledge/sources/${id}`, { method: 'DELETE' });
}

export async function ingestKnowledge(payload: { name: string; content: string; mime?: string; kind?: string; projectId?: number }) {
  return request<{ id: number; duplicate: boolean; chunkCount: number | null }>('/api/knowledge/sources', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export async function searchKnowledge(query: string, projectId?: number | null) {
  const suffix = projectId ? `&projectId=${projectId}` : '';
  const data = await request<{ query: string; results: KnowledgeSearchHit[] }>(
    `/api/knowledge/search?q=${encodeURIComponent(query)}${suffix}`
  );
  return data.results || [];
}

export async function fetchSkills() {
  const data = await request<{ skills: KnowledgeSkill[] }>('/api/knowledge/skills');
  return data.skills || [];
}

export async function createSkill(payload: {
  name: string;
  content: string;
  kind?: string;
  triggerKind?: string | null;
  roleKey?: string | null;
  rules?: Array<{ type: string; value: string | number; message?: string }>;
  status?: string;
}) {
  return request<{ id: number }>('/api/knowledge/skills', { method: 'POST', body: JSON.stringify(payload) });
}

export async function extractSkill(sourceId: number, projectId?: number | null) {
  return request<{ skillId: number | null; candidateId?: number; draft: Record<string, unknown> }>('/api/knowledge/skills/extract', {
    method: 'POST',
    body: JSON.stringify({ sourceId, projectId: projectId || undefined })
  });
}

export interface SkillVersion {
  id: number;
  skillId: number;
  version: number;
  skillType: string;
  content: { name?: string; kind?: string; content?: string; rules?: unknown[]; procedure?: unknown[]; sourceRefs?: unknown[] };
  sourceRefs: unknown[];
  scope: Record<string, unknown>;
  status: 'draft' | 'in_review' | 'published' | 'archived';
  reviewId?: number | null;
  createdAt?: string;
  publishedAt?: string | null;
}

export interface SkillCandidate {
  id: number;
  projectId?: number | null;
  name: string;
  skillType: string;
  content: { name?: string; kind?: string; content?: string } & Record<string, unknown>;
  sourceRefs: unknown[];
  scope: Record<string, unknown>;
  status: 'draft' | 'in_review' | 'published' | 'rejected';
  createdAt?: string;
  reviewedAt?: string | null;
}

export async function fetchSkillGovernanceStatus() {
  const data = await request<{ enabled: boolean }>('/api/knowledge/skill-governance');
  return Boolean(data.enabled);
}

export async function fetchSkillVersions(skillId: number) {
  const data = await request<{ versions: SkillVersion[] }>(`/api/knowledge/skills/${skillId}/versions`);
  return data.versions || [];
}

export async function createSkillVersion(skillId: number, patch: { content?: string; name?: string } = {}) {
  return request<SkillVersion>(`/api/knowledge/skills/${skillId}/versions`, { method: 'POST', body: JSON.stringify(patch) });
}

export async function approveSkillVersion(id: number, comment = '') {
  return request<{ versionId: number; skillId: number; version: number; reviewId: number }>(`/api/knowledge/skill-versions/${id}/approve`, {
    method: 'POST', body: JSON.stringify({ comment })
  });
}

export async function rollbackSkillVersion(id: number, comment = '') {
  return request<{ versionId: number; skillId: number; version: number; reviewId: number }>(`/api/knowledge/skill-versions/${id}/rollback`, {
    method: 'POST', body: JSON.stringify({ comment })
  });
}

export async function fetchSkillCandidates(status?: string | null) {
  const suffix = status ? `?status=${encodeURIComponent(status)}` : '';
  const data = await request<{ candidates: SkillCandidate[] }>(`/api/knowledge/skill-candidates${suffix}`);
  return data.candidates || [];
}

export async function submitSkillCandidate(id: number) {
  return request<SkillCandidate>(`/api/knowledge/skill-candidates/${id}/submit`, { method: 'POST', body: JSON.stringify({}) });
}

export async function reviewSkillCandidate(id: number, decision: 'approve' | 'reject', comment = '') {
  return request<{ candidate: SkillCandidate; skillId: number | null }>(`/api/knowledge/skill-candidates/${id}/review`, {
    method: 'POST', body: JSON.stringify({ decision, comment })
  });
}

export interface SkillMetric {
  id: number;
  name: string;
  status: string;
  version: number;
  usageCount: number;
  passCount: number;
  runCount: number;
  passRuns: number;
  passRate: number | null;
  lastRunAt?: string | null;
}

export async function fetchSkillMetrics() {
  const data = await request<{ metrics: SkillMetric[] }>('/api/knowledge/skills/metrics');
  return data.metrics || [];
}

export async function retireSkillById(id: number) {
  return request<{ id: number; status: string; enabled: boolean }>(`/api/knowledge/skills/${id}/retire`, { method: 'POST', body: JSON.stringify({}) });
}

export async function restoreSkillById(id: number) {
  return request<{ id: number; status: string; enabled: boolean }>(`/api/knowledge/skills/${id}/restore`, { method: 'POST', body: JSON.stringify({}) });
}

export async function generateRetroCandidate(projectId: number) {
  return request<SkillCandidate>('/api/reports/retro', { method: 'POST', body: JSON.stringify({ projectId }) });
}

export async function updateSkill(id: number, patch: {
  enabled?: boolean;
  name?: string;
  content?: string;
  kind?: string;
  triggerKind?: string | null;
  roleKey?: string | null;
  rules?: Array<{ type: string; value: string | number; message?: string }>;
  status?: string;
}) {
  return request<{ success: boolean }>(`/api/knowledge/skills/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(patch)
  });
}

export async function deleteSkill(id: number) {
  return request<{ success: boolean }>(`/api/knowledge/skills/${id}`, { method: 'DELETE' });
}

// ---------- 设计语言库（E6） ----------

export interface DesignLanguage {
  id: number;
  name: string;
  scope: 'company' | 'project';
  projectId: number | null;
  parentId: number | null;
  enabled: boolean;
  version: number;
  groups: {
    materials: Record<string, string>;
    palette: Record<string, string>;
    expression: Record<string, string>;
    constraints: { must?: string[]; never?: string[] };
  };
  rules: Array<{ type: string; value: string | number; message?: string }>;
  updatedAt?: string;
}

export interface DesignLanguagePayload {
  id?: number;
  name: string;
  scope?: 'company' | 'project';
  projectId?: number | null;
  parentId?: number | null;
  enabled?: boolean;
  groups?: {
    materials?: Record<string, string>;
    palette?: Record<string, string>;
    expression?: Record<string, string>;
    constraints?: { must?: string[]; never?: string[] };
  };
  rules?: Array<{ type: string; value: string | number; message?: string }>;
}

export async function fetchDesignLanguages(projectId?: number | null) {
  const suffix = projectId ? `?projectId=${projectId}` : '';
  const data = await request<{ languages: DesignLanguage[] }>(`/api/design-languages${suffix}`);
  return data.languages || [];
}

export async function saveDesignLanguage(payload: DesignLanguagePayload) {
  const path = payload.id ? `/api/design-languages/${payload.id}` : '/api/design-languages';
  return request<{ id: number }>(path, {
    method: payload.id ? 'PATCH' : 'POST',
    body: JSON.stringify(payload)
  });
}

export async function deleteDesignLanguage(id: number) {
  return request<{ success: boolean }>(`/api/design-languages/${id}`, { method: 'DELETE' });
}

/** 解析"这次该用哪套语言"：返回合并后的语言、提示词前缀与验收清单 */
export async function resolveDesignLanguage(params: { projectId?: number | null; languageId?: number | null }) {
  const query = new URLSearchParams();
  if (params.projectId) query.set('projectId', String(params.projectId));
  if (params.languageId) query.set('languageId', String(params.languageId));
  const suffix = query.toString() ? `?${query.toString()}` : '';
  return request<{
    language: DesignLanguage | null;
    promptPrefix: string;
    checklist: Array<{ type: string; value: string | number; message?: string }>;
  }>(`/api/design-languages/resolve${suffix}`);
}

// ---------- 参考资产（E1） ----------

export interface ReferenceAsset {
  id: number;
  projectId: number | null;
  url: string;
  role: string;
  roleLabel: string;
  label: string;
  source: string;
  enabled: boolean;
}

export async function fetchReferenceAssets(projectId?: number | null) {
  const suffix = projectId ? `?projectId=${projectId}` : '';
  return request<{
    assets: ReferenceAsset[];
    roles: string[];
    roleLabels: Record<string, string>;
    limit: number;
  }>(`/api/reference-assets${suffix}`);
}

export async function saveReferenceAsset(payload: {
  id?: number;
  projectId?: number | null;
  url: string;
  role?: string;
  label?: string;
  source?: string;
  sourceJobId?: string;
  enabled?: boolean;
}) {
  const path = payload.id ? `/api/reference-assets/${payload.id}` : '/api/reference-assets';
  return request<{ id: number }>(path, {
    method: payload.id ? 'PATCH' : 'POST',
    body: JSON.stringify(payload)
  });
}

export async function deleteReferenceAsset(id: number) {
  return request<{ success: boolean }>(`/api/reference-assets/${id}`, { method: 'DELETE' });
}

// ---------- 数字员工与任务单 ----------

export interface Agent {
  id: number;
  key: string;
  name: string;
  role: string;
  prompt: string;
  providerKey?: string | null;
  model?: string | null;
  capabilities: string[];
  enabled: boolean;
}

export interface EmployeeContract {
  key: string;
  name: string;
  agentKey: string;
  roleKey: string;
  description: string;
  triggerKinds: string[];
  allowedTools: string[];
  allowedSkillRoles: string[];
  canCallPeers: boolean;
}

export async function fetchEmployees() {
  const data = await request<{ enabled: boolean; toolCatalog: string[]; employees: EmployeeContract[] }>('/api/employees');
  return { enabled: Boolean(data.enabled), toolCatalog: data.toolCatalog || [], employees: data.employees || [] };
}

export interface BriefItem {
  id: number;
  seq: number;
  kind: string;
  title: string;
  instruction: string;
  agentId: number | null;
  agentName: string | null;
  agentRole: string | null;
  status: 'todo' | 'running' | 'review' | 'done' | 'failed';
  reviewStatus: 'none' | 'passed' | 'rejected';
  jobId?: string | null;
  output?: string | null;
  itemError?: string | null;
}

export interface BriefSummary {
  id: number;
  title: string;
  industry?: string | null;
  status: string;
  deliverables: string[];
  itemCount: number;
  doneCount: number;
  createdAt: string;
}

export interface BriefDetail {
  brief: BriefSummary & { rawInput?: string | null; constraints?: string[]; directionStatus?: string; directionText?: string | null };
  items: BriefItem[];
  planSource?: 'ai' | 'template' | 'existing';
}

export async function fetchAgents() {
  const data = await request<{ agents: Agent[] }>('/api/agents');
  return data.agents || [];
}

export async function createAgent(payload: { name: string; role: string; prompt?: string }) {
  return request<{ id: number }>('/api/agents', { method: 'POST', body: JSON.stringify(payload) });
}

export async function updateAgent(id: number, patch: { enabled?: boolean; name?: string; role?: string; prompt?: string }) {
  return request<{ success: boolean }>(`/api/agents/${id}`, { method: 'PATCH', body: JSON.stringify(patch) });
}

export async function deleteAgent(id: number) {
  return request<{ success: boolean }>(`/api/agents/${id}`, { method: 'DELETE' });
}

export async function fetchBriefs() {
  const data = await request<{ briefs: BriefSummary[] }>('/api/briefs');
  return data.briefs || [];
}

export async function createBrief(payload: { title: string; industry?: string; rawInput?: string; deliverables?: string[]; projectId?: number }) {
  return request<{ id: number }>('/api/briefs', { method: 'POST', body: JSON.stringify(payload) });
}

export async function fetchBrief(id: number) {
  return request<BriefDetail>(`/api/briefs/${id}`);
}

export async function planBrief(id: number) {
  return request<BriefDetail>(`/api/briefs/${id}/plan`, { method: 'POST' });
}

export async function updateBriefItem(id: number, patch: { status?: string; reviewStatus?: string; agentId?: number | null }) {
  return request<{ success: boolean }>(`/api/briefs/items/${id}`, { method: 'PATCH', body: JSON.stringify(patch) });
}

export async function runBriefItem(id: number) {
  return request<{ jobId: string }>(`/api/briefs/items/${id}/run`, { method: 'POST' });
}

// ---------- TaskRun 与依赖（B-04） ----------

export interface TaskRun {
  id: number;
  taskId: number;
  runNo: number;
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'blocked';
  jobId?: string | null;
  provider?: string | null;
  model?: string | null;
  directionId?: number | null;
  output?: { text?: string } | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  cost?: { usage?: Record<string, number> | null; estimate?: number | null } | null;
  startedAt?: string | null;
  finishedAt?: string | null;
  createdAt?: string;
}

export interface TaskDependency {
  taskId: number;
  title: string;
  status: string;
  stale?: boolean;
}

export async function listTaskRuns(taskId: number) {
  const data = await request<{ runs: TaskRun[] }>(`/api/tasks/${taskId}/runs`);
  return data.runs || [];
}

export interface TaskFeedback {
  id: number;
  taskId: number | null;
  taskRunId: number | null;
  directionId: number | null;
  verdict: 'note' | 'approve' | 'reject';
  comment: string;
  createdAt?: string;
}

export async function startTaskRun(taskId: number, payload: { providerKey?: string; model?: string; idempotencyKey?: string; directionId?: number | null } = {}) {
  return request<{ run: TaskRun; blocked?: boolean; blockers?: TaskDependency[]; idempotent?: boolean }>(`/api/tasks/${taskId}/runs`, {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export async function listTaskFeedback(taskId: number) {
  const data = await request<{ feedback: TaskFeedback[] }>(`/api/tasks/${taskId}/feedback`);
  return data.feedback || [];
}

export async function addTaskFeedback(runId: number, payload: { verdict?: TaskFeedback['verdict']; comment?: string } = {}) {
  return request<TaskFeedback>(`/api/task-runs/${runId}/feedback`, { method: 'POST', body: JSON.stringify(payload) });
}

export interface QualityCheck {
  key: string;
  status: 'pass' | 'warn' | 'fail';
  message: string;
}

export interface QualityResult {
  passed: boolean;
  checks: QualityCheck[];
  checkedAt?: string;
}

export async function fetchTaskQuality(runId: number) {
  return request<QualityResult>(`/api/quality/task-runs/${runId}`);
}

export async function fetchProjectQuality(projectId: number) {
  return request<QualityResult>(`/api/quality/projects/${projectId}`);
}

export interface ReviewQueue {
  tasks: Array<{ id: number; briefId: number; title: string; status: string; reviewStatus: string; kind: string; projectId: number; planTitle: string; submitterId?: string; submitter?: string }>;
  reviews: Array<{ id: number; gate: string; targetType: string; targetId: number; status: string; comment?: string; reviewer?: string | null; skillId?: number | null }>;
  draftDeliverables: Array<{ id: number; title: string; formats: string[]; version: number; fileUrl?: string | null }>;
}

export async function fetchReviewQueue(projectId?: number | null) {
  const suffix = projectId ? `?projectId=${projectId}` : '';
  return request<ReviewQueue>(`/api/review-queue${suffix}`);
}

export async function decideReviewTask(taskId: number, decision: 'approve' | 'reject', comment = '') {
  return request<{ id: number; status: string; reviewStatus: string }>(`/api/review-queue/tasks/${taskId}/decide`, {
    method: 'POST', body: JSON.stringify({ decision, comment })
  });
}

export async function cancelTaskRun(runId: number) {
  return request<{ run: TaskRun }>(`/api/task-runs/${runId}/cancel`, { method: 'POST', body: JSON.stringify({}) });
}

export async function retryTaskRun(runId: number) {
  return request<{ run: TaskRun }>(`/api/task-runs/${runId}/retry`, { method: 'POST', body: JSON.stringify({}) });
}

export async function listTaskDependencies(taskId: number) {
  const data = await request<{ dependencies: TaskDependency[] }>(`/api/tasks/${taskId}/dependencies`);
  return data.dependencies || [];
}

export async function addTaskDependency(taskId: number, dependsOnTaskId: number) {
  const data = await request<{ dependencies: TaskDependency[] }>(`/api/tasks/${taskId}/dependencies`, {
    method: 'POST',
    body: JSON.stringify({ dependsOnTaskId })
  });
  return data.dependencies || [];
}

export async function removeTaskDependency(taskId: number, dependsOnTaskId: number) {
  const data = await request<{ dependencies: TaskDependency[] }>(`/api/tasks/${taskId}/dependencies/${dependsOnTaskId}`, { method: 'DELETE' });
  return data.dependencies || [];
}

// ---------- 设计 Brief + G1（B-02） ----------

export interface DesignBriefField {
  label: string;
  value: string | number | null;
  unit?: string | null;
  source?: string | null;
}

export interface DesignBriefMissing {
  key: string;
  label: string;
  reason: string;
}

export interface DesignBriefVersion {
  id: number;
  briefId: number;
  version: number;
  status: 'draft' | 'confirmed' | 'locked' | 'superseded';
  content: { fields?: Record<string, DesignBriefField> };
  sources?: Array<{ field: string; source: string }>;
  missing: DesignBriefMissing[];
  confirmedAt?: string | null;
}

export interface DesignBriefState {
  brief: { id: number; projectId: number; status: string; currentVersion: number } | null;
  currentVersion: DesignBriefVersion | null;
  versions: DesignBriefVersion[];
  affectedTasks?: Array<{ id: number; title: string; status: string; taskPlanId: number }>;
}

export async function fetchDesignBrief(projectId: number) {
  return request<DesignBriefState>(`/api/projects/${projectId}/design-brief`);
}

export async function createDesignBriefDraft(projectId: number) {
  return request<DesignBriefState>(`/api/projects/${projectId}/design-brief/draft`, { method: 'POST', body: JSON.stringify({}) });
}

export async function updateDesignBrief(
  briefId: number,
  patch: { expectedVersion?: number; content?: unknown; missing?: DesignBriefMissing[]; sources?: unknown[] }
) {
  return request<DesignBriefState>(`/api/design-briefs/${briefId}`, { method: 'PATCH', body: JSON.stringify(patch) });
}

export async function confirmDesignBrief(briefId: number, expectedVersion: number) {
  return request<DesignBriefState>(`/api/design-briefs/${briefId}/confirm`, {
    method: 'POST',
    body: JSON.stringify({ expectedVersion })
  });
}

export async function reviseDesignBrief(briefId: number) {
  return request<DesignBriefState>(`/api/design-briefs/${briefId}/revise`, { method: 'POST', body: JSON.stringify({}) });
}

// ---------- 数据外发同意（B-06） ----------

export interface ConsentDetails {
  required?: boolean;
  projectId?: number | null;
  purpose: string;
  provider: string;
  model: string;
  isFreeEndpoint?: boolean;
  feeEstimate?: number | null;
  currency?: string;
  scopeSummary?: Record<string, unknown>;
  dataSummary?: Record<string, unknown>;
  warnings?: string[];
}

// ---------- 方向 + G2（B-03） ----------

export interface DirectionCandidate {
  id: number;
  projectId: number;
  briefVersionId: number | null;
  title: string;
  summary: string;
  payload: {
    styleKey?: string;
    keywords?: string[];
    massing?: Record<string, unknown>;
    program?: Record<string, unknown>;
    materials?: string[];
    landscape?: string;
    pros?: string[];
    cons?: string[];
    comparison?: Record<string, string>;
    assumptions?: string[];
    facts?: Record<string, unknown>;
  };
  status: 'proposed' | 'approved' | 'rejected' | 'archived';
  decidedAt?: string | null;
  supersededBy?: number | null;
  createdAt?: string;
}

export interface DirectionsState {
  directions: DirectionCandidate[];
  g2: {
    approved: boolean;
    directionId: number | null;
    briefVersionId: number | null;
    currentBriefVersionId: number | null;
    g1Approved: boolean;
  };
}

export async function fetchDirections(projectId: number) {
  return request<DirectionsState>(`/api/projects/${projectId}/directions`);
}

export async function generateDirections(projectId: number, force = false) {
  return request<DirectionsState>(`/api/projects/${projectId}/directions/generate`, {
    method: 'POST',
    body: JSON.stringify({ force })
  });
}

export async function selectDirection(id: number) {
  return request<DirectionsState>(`/api/directions/${id}/select`, { method: 'POST', body: JSON.stringify({}) });
}

export async function rejectDirection(id: number) {
  return request<DirectionsState>(`/api/directions/${id}/reject`, { method: 'POST', body: JSON.stringify({}) });
}

export async function archiveDirection(id: number) {
  return request<DirectionsState>(`/api/directions/${id}/archive`, { method: 'POST', body: JSON.stringify({}) });
}

export interface ProjectConsent {
  id: number;
  projectId: number;
  taskRunId?: number | null;
  purpose: string;
  scopeSummary?: Record<string, unknown>;
  provider: string;
  model: string;
  isFreeEndpoint?: boolean;
  feeEstimate?: number | null;
  currency?: string | null;
  status: 'granted' | 'denied' | 'revoked' | 'expired';
  grantedAt?: string | null;
  expiresAt?: string | null;
  revokedAt?: string | null;
  createdAt?: string;
}

export interface ProjectModelCall {
  id: number;
  taskRunId?: number | null;
  purpose: string;
  provider: string;
  model: string;
  status: string;
  costAmount?: number | null;
  costCurrency?: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  startedAt?: string | null;
  finishedAt?: string | null;
  createdAt?: string;
}

export async function listProjectConsents(projectId: number) {
  const data = await request<{ consents: ProjectConsent[] }>(`/api/projects/${projectId}/consents`);
  return data.consents || [];
}

export async function revokeConsent(id: number) {
  return request<{ revoked: boolean }>(`/api/consents/${id}`, { method: 'DELETE' });
}

export async function listProjectModelCalls(projectId: number) {
  const data = await request<{ calls: ProjectModelCall[] }>(`/api/projects/${projectId}/model-calls`);
  return data.calls || [];
}

export async function createConsent(payload: {
  projectId: number;
  purpose: string;
  provider: string;
  model: string;
  scopeSummary?: Record<string, unknown>;
  dataSummary?: Record<string, unknown>;
  isFreeEndpoint?: boolean;
  feeEstimate?: number | null;
  currency?: string;
  decision: 'grant' | 'deny';
  ttlMinutes?: number;
}) {
  return request<{ id: number; status: string }>('/api/consents', { method: 'POST', body: JSON.stringify(payload) });
}

// ---------- 交付物 ----------

export interface Deliverable {
  id: number;
  itemId?: number | null;
  title: string;
  briefTitle?: string | null;
  type: 'pptx' | 'html' | 'zip';
  fileUrl: string;
  version: number;
  reviewStatus: 'none' | 'passed' | 'rejected';
  createdAt: string;
}

export async function fetchDeliverables() {
  const data = await request<{ deliverables: Deliverable[] }>('/api/deliverables');
  return data.deliverables || [];
}

export interface GalleryImage {
  url: string;
  /** 相对 uploads/studio 的路径，删除时用它 */
  rel: string;
  name: string;
  size: number;
  mtime: number;
  jobId: string;
  /** 早期无归属的历史文件 */
  legacy?: boolean;
}

/** 云端生成图列表（按时间倒序） */
export async function fetchGalleryImages(limit = 120) {
  const data = await request<{ images: GalleryImage[] }>(`/api/gallery/images?limit=${limit}`);
  return data.images || [];
}

/** 删除一张作品（只需文件名，服务端只会在自己的目录与历史根目录里查找） */
export async function deleteGalleryImage(name: string) {
  await request<{ success: boolean }>('/api/gallery/delete', {
    method: 'POST',
    body: JSON.stringify({ name })
  });
}

export async function createItemDeliverable(itemId: number, type: 'pptx' | 'html') {
  return request<{ id: number; title: string; type: string; fileUrl: string; version: number; slidesSource?: string }>(
    `/api/deliverables/items/${itemId}`,
    { method: 'POST', body: JSON.stringify({ type }) }
  );
}

export async function updateDeliverableReview(id: number, reviewStatus: 'passed' | 'rejected' | 'none') {
  return request<{ success: boolean }>(`/api/deliverables/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ reviewStatus })
  });
}

// ---------- 交付版本与 G3（B-08） ----------

export interface DeliveryVersion {
  id: number;
  legacyDeliverableId?: number | null;
  taskPlanId?: number | null;
  title: string;
  formats: string[];
  version: number;
  status: 'draft' | 'final';
  fileUrl?: string | null;
  reviewId?: number | null;
  approvedBy?: string | null;
  approvedAt?: string | null;
  createdAt?: string;
  manifest?: {
    designBriefVersionId?: number | null;
    directionId?: number | null;
    knowledgeSourceCount?: number;
    modelCallCount?: number;
    backfilled?: boolean;
  };
}

export interface DeliveryState {
  versions: DeliveryVersion[];
  g3: {
    approved: boolean;
    reviewId?: number | null;
    decidedAt?: string | null;
    pendingDraftCount: number;
    finalCount: number;
  };
}

export async function fetchProjectDelivery(projectId: number) {
  return request<DeliveryState>(`/api/projects/${projectId}/delivery`);
}

export async function approveProjectG3(projectId: number, payload: { versionIds?: number[]; comment?: string } = {}) {
  return request<DeliveryState>(`/api/projects/${projectId}/delivery/g3`, { method: 'POST', body: JSON.stringify(payload) });
}

// ---------- 项目 ----------

export interface SourceGrant {
  id: number;
  projectId: number;
  rootPath: string;
  excludes: string[];
  status: 'active' | 'revoked';
  createdAt?: string;
  revokedAt?: string | null;
}

export async function fetchSourceGrants(projectId: number) {
  const data = await request<{ grants: SourceGrant[] }>(`/api/projects/${projectId}/source-grants`);
  return data.grants || [];
}

export async function createSourceGrant(projectId: number, payload: { rootPath?: string; excludes?: string[] } = {}) {
  return request<SourceGrant>(`/api/projects/${projectId}/source-grants`, { method: 'POST', body: JSON.stringify(payload) });
}

export async function revokeSourceGrant(id: number) {
  return request<SourceGrant>(`/api/source-grants/${id}/revoke`, { method: 'POST', body: JSON.stringify({}) });
}

export interface ProjectMember {
  id: number;
  projectId: number;
  userId: string;
  role: 'owner' | 'editor' | 'reviewer' | 'viewer';
  email?: string | null;
  nickname?: string | null;
  createdAt?: string;
}

export async function fetchRbacStatus() {
  const data = await request<{ enabled: boolean }>('/api/rbac/status');
  return Boolean(data.enabled);
}

export async function fetchProjectMembers(projectId: number) {
  const data = await request<{ members: ProjectMember[] }>(`/api/projects/${projectId}/members`);
  return data.members || [];
}

export async function addProjectMember(projectId: number, payload: { email: string; role: ProjectMember['role'] }) {
  return request<ProjectMember>(`/api/projects/${projectId}/members`, { method: 'POST', body: JSON.stringify(payload) });
}

export async function updateProjectMemberRole(projectId: number, userId: string, role: ProjectMember['role']) {
  return request<ProjectMember>(`/api/projects/${projectId}/members/${encodeURIComponent(userId)}`, { method: 'PATCH', body: JSON.stringify({ role }) });
}

export async function removeProjectMember(projectId: number, userId: string) {
  return request<{ ok: boolean; userId: string }>(`/api/projects/${projectId}/members/${encodeURIComponent(userId)}`, { method: 'DELETE' });
}

export interface TaggingAsset {
  assetType: 'project_media' | 'knowledge_asset';
  assetId: number;
  name: string;
  projectId?: number | null;
  url?: string;
  provider?: string | null;
  mime?: string | null;
}

export interface AssetTag {
  id: number;
  projectId?: number | null;
  assetType: string;
  assetId: number;
  tagGroup: 'style' | 'space' | 'material' | 'scene';
  tag: string;
  source: string;
  license?: string | null;
  note?: string | null;
  createdAt?: string;
}

export async function fetchTaggingAssets(projectId?: number | null) {
  const suffix = projectId ? `?projectId=${projectId}` : '';
  const data = await request<{ assets: TaggingAsset[] }>(`/api/asset-tags/assets${suffix}`);
  return data.assets || [];
}

export async function fetchAssetTags(assetType: string, assetId: number) {
  const data = await request<{ tags: AssetTag[] }>(`/api/asset-tags/assets/${encodeURIComponent(assetType)}/${assetId}`);
  return data.tags || [];
}

export async function searchAssetsByTags(payload: { tagGroup?: string | null; tag?: string | null; projectId?: number | null }) {
  const params = new URLSearchParams();
  if (payload.tagGroup) params.set('tagGroup', payload.tagGroup);
  if (payload.tag) params.set('tag', payload.tag);
  if (payload.projectId) params.set('projectId', String(payload.projectId));
  const data = await request<{ results: Array<{ asset: TaggingAsset; tags: AssetTag[] }> }>(`/api/asset-tags/search?${params.toString()}`);
  return data.results || [];
}

export async function addAssetTag(payload: { assetType: string; assetId: number; tagGroup: string; tag: string; license?: string; note?: string }) {
  return request<AssetTag>('/api/asset-tags', { method: 'POST', body: JSON.stringify(payload) });
}

export async function removeAssetTag(id: number) {
  return request<{ ok: boolean }>(`/api/asset-tags/${id}`, { method: 'DELETE' });
}

export interface ArtifactVersion {
  id: number;
  artifactId: number;
  version: number;
  taskRunId?: number | null;
  directionId?: number | null;
  fileUrl?: string | null;
  prompt?: string;
  provider?: string | null;
  model?: string | null;
  adopted?: boolean;
  createdAt?: string;
  links?: Array<{ id: number; refType: string; refId: number; note?: string }>;
}

export interface Artifact {
  id: number;
  projectId?: number | null;
  kind: string;
  title: string;
  currentVersion: number;
  versionCount?: number;
  versions: ArtifactVersion[];
}

export async function fetchArtifacts(projectId?: number | null) {
  const suffix = projectId ? `?projectId=${projectId}` : '';
  const data = await request<{ artifacts: Artifact[] }>(`/api/artifacts${suffix}`);
  return data.artifacts || [];
}

export async function fetchArtifact(id: number) {
  return request<Artifact>(`/api/artifacts/${id}`);
}

export async function addArtifactVersion(id: number, payload: { fileUrl?: string | null; prompt?: string; provider?: string | null; model?: string | null; adopt?: boolean }) {
  return request<ArtifactVersion>(`/api/artifacts/${id}/versions`, { method: 'POST', body: JSON.stringify(payload) });
}

export async function adoptArtifactVersion(versionId: number) {
  return request<Artifact>(`/api/artifacts/versions/${versionId}/adopt`, { method: 'POST', body: JSON.stringify({}) });
}

export async function addArtifactLink(versionId: number, payload: { refType: string; refId: number; note?: string }) {
  return request(`/api/artifacts/versions/${versionId}/links`, { method: 'POST', body: JSON.stringify(payload) });
}

export interface ReportSection {
  key: string;
  title: string;
  content: string;
}

export interface Report {
  id: number;
  projectId: number;
  version: number;
  title: string;
  fileUrl?: string | null;
  createdAt?: string;
  content?: {
    sections: ReportSection[];
    licenses?: Array<{ assetType: string; assetId: number; group: string; tag: string; license: string }>;
    sources?: Array<{ id: number; name: string; kind: string; status: string }>;
  };
}

export async function fetchReports(projectId: number) {
  const data = await request<{ reports: Report[] }>(`/api/reports?projectId=${projectId}`);
  return data.reports || [];
}

export async function fetchReport(id: number) {
  return request<Report>(`/api/reports/${id}`);
}

export async function assembleReport(projectId: number, title = currentLang() === 'zh' ? '项目汇报' : 'Project Report') {
  return request<Report>('/api/reports/assemble', { method: 'POST', body: JSON.stringify({ projectId, title }) });
}

export async function updateReportSection(id: number, section: string, content: string) {
  return request<Report>(`/api/reports/${id}/sections`, { method: 'POST', body: JSON.stringify({ section, content }) });
}

export async function compareReports(projectId: number, a: number, b: number) {
  return request<{ changed: boolean; changes: Array<{ key: string; status: string; title?: string; before?: string; after?: string }> }>(`/api/reports/compare?projectId=${projectId}&a=${a}&b=${b}`);
}

export async function exportReport(id: number) {
  return request<{ url: string; files: number; manifest: Record<string, unknown> }>(`/api/reports/${id}/export`, { method: 'POST', body: JSON.stringify({}) });
}

export interface CanvasProjection {
  projectId: number;
  tasks: Array<{ id: number; briefId: number; seq?: number; kind?: string; title: string; status: string; stale?: boolean; jobId?: string | null }>;
  taskRuns?: Array<{
    id: number;
    taskId: number;
    runNo: number;
    status: string;
    provider?: string | null;
    model?: string | null;
    taskTitle?: string | null;
    taskKind?: string | null;
    errorCode?: string | null;
    errorMessage?: string | null;
    createdAt?: string;
    finishedAt?: string | null;
  }>;
  delivery?: { g3?: { approved: boolean; pendingDraftCount: number; finalCount: number }; versions?: DeliveryVersion[] } | null;
}

export async function fetchCanvasProjection(projectId: number) {
  return request<CanvasProjection>(`/api/studio/projects/${projectId}/canvas-projection`);
}

export interface Project {
  id: number;
  name: string;
  description: string;
  designConditions: string;
  rootPath?: string | null;
  templateName?: string | null;
  siteAnalysis?: string | null;
  siteAnalysisAt?: string | null;
  masterPlanUrl?: string | null;
  masterPlanName?: string | null;
  masterPlanMime?: string | null;
  sketches?: Array<{ url: string; name: string; note?: string | null; visionText?: string | null; createdAt?: string }>;
  briefCount: number;
  sourceCount: number;
  deliverableCount: number;
  createdAt: string;
  updatedAt: string;
  recentBriefs?: Array<{ id: number; title: string; status: string; updatedAt: string }>;
}

export async function fetchProjects() {
  const data = await request<{ projects: Project[] }>('/api/projects');
  return data.projects || [];
}

export interface ProjectBrowse {
  path: string | null;
  parent: string | null;
  roots: string[];
  dirs: Array<{ name: string; path: string }>;
}

export async function browseProjectDirs(dirPath?: string | null) {
  const suffix = dirPath ? `?path=${encodeURIComponent(dirPath)}` : '';
  const data = await request<ProjectBrowse>(`/api/projects/browse${suffix}`);
  return {
    path: data?.path ?? null,
    parent: data?.parent ?? null,
    roots: Array.isArray(data?.roots) ? data.roots : [],
    dirs: Array.isArray(data?.dirs) ? data.dirs : []
  };
}

export async function pickProjectFolder() {
  return request<{ path: string | null; cancelled: boolean }>('/api/projects/pick-folder', { method: 'POST' });
}

export async function openProjectFolder(dirPath: string) {
  return request<{ success: boolean }>('/api/projects/open-folder', {
    method: 'POST',
    body: JSON.stringify({ path: dirPath })
  });
}

export async function mkdirProjectDir(parent: string, name: string) {
  return request<{ path: string }>('/api/projects/mkdir', {
    method: 'POST',
    body: JSON.stringify({ parent, name })
  });
}

export interface ProjectTemplate {
  key: string;
  name: string;
  desc: string;
  deliverables: string[];
  taskCount: number;
}

export async function fetchProjectTemplates() {
  const data = await request<{ templates: ProjectTemplate[] }>('/api/projects/templates');
  return data.templates || [];
}

export async function createProject(payload: { name: string; description?: string; designConditions?: string; rootPath?: string; templateKey?: string }) {
  return request<{ id: number }>('/api/projects', { method: 'POST', body: JSON.stringify(payload) });
}

export async function fetchProject(id: number) {
  const data = await request<{ project: Project }>(`/api/projects/${id}`);
  return data.project;
}

export async function updateProject(id: number, patch: { name?: string; description?: string; designConditions?: string; rootPath?: string }) {
  return request<{ success: boolean }>(`/api/projects/${id}`, { method: 'PATCH', body: JSON.stringify(patch) });
}

export async function analyzeProjectSite(id: number) {
  return request<{ text: string; model: string; provider: string }>(`/api/projects/${id}/analyze-site`, { method: 'POST' });
}

export async function importProjectDocs(id: number) {
  return request<{ jobId: string }>(`/api/projects/${id}/import-docs`, { method: 'POST' });
}

export async function uploadProjectMasterPlan(id: number, file: File) {
  const token = requestToken();
  const form = new FormData();
  form.append('file', file);
  const response = await fetch(`${apiBase()}/api/projects/${id}/master-plan`, {
    method: 'POST',
    headers: { 'X-Session-Token': token },
    body: form
  });
  const data = await response.json().catch(() => null);
  if (!response.ok)
    throw new StudioError(
      data?.error?.code || 'UPLOAD_FAILED',
      data?.error?.message || (currentLang() === 'zh' ? '现状地形图上传失败' : 'Site plan upload failed')
    );

  return data as { url: string; name: string };
}

export async function proposeDirection(briefId: number) {
  return request<{ directionStatus: string; directionText: string }>(`/api/briefs/${briefId}/direction`, { method: 'POST' });
}

export async function decideDirection(briefId: number, status: 'approved' | 'rejected') {
  return request<{ directionStatus: string }>(`/api/briefs/${briefId}/direction`, {
    method: 'PATCH',
    body: JSON.stringify({ status })
  });
}

export async function runBriefAll(briefId: number) {
  return request<{ results: Array<{ id: number; title: string; status: string; error?: string }> }>(`/api/briefs/${briefId}/run-all`, { method: 'POST' });
}

export async function uploadProjectSketch(id: number, file: File, note = '') {
  const token = requestToken();
  const form = new FormData();
  form.append('file', file);
  if (note) form.append('note', note);
  const response = await fetch(`${apiBase()}/api/projects/${id}/sketches`, {
    method: 'POST',
    headers: { 'X-Session-Token': token },
    body: form
  });
  const data = await response.json().catch(() => null);
  if (!response.ok)
    throw new StudioError(
      data?.error?.code || 'SKETCH_UPLOAD_FAILED',
      data?.error?.message || (currentLang() === 'zh' ? '草图上传失败' : 'Sketch upload failed')
    );

  return data as { sketches: Array<{ url: string; name: string; note?: string | null; visionText?: string | null }> };
}

export async function analyzeProjectSketch(id: number, index: number) {
  return request<{ visionText: string; model: string; sketches: unknown[] }>(`/api/projects/${id}/sketches/${index}/analyze`, { method: 'POST' });
}

export async function deleteProjectSketch(id: number, index: number) {
  return request<{ sketches: unknown[] }>(`/api/projects/${id}/sketches/${index}`, { method: 'DELETE' });
}

export interface MediaOperation {
  key: string;
  label: string;
}

export async function fetchMediaOperations() {
  const data = await request<{ operations: MediaOperation[] }>('/api/media/operations');
  return data.operations || [];
}

export async function generateMedia(payload: {
  operation: string;
  prompt: string;
  referenceUrl?: string;
  size?: string;
  n?: number;
  projectId?: number | null;
}) {
  return request<{ operation: string; provider: string; model: string; urls: string[]; prompt: string }>('/api/media/generate', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export interface ProjectMedia {
  id: number;
  url: string;
  operation: string;
  prompt?: string | null;
  provider?: string | null;
  referenceUrl?: string | null;
  createdAt?: string;
}

export async function fetchProjectMedia(projectId: number) {
  const data = await request<{ media: ProjectMedia[] }>(`/api/media/project/${projectId}`);
  return data.media || [];
}

export async function exportProjectPackage(projectId: number) {
  return request<{ url: string; files: number }>(`/api/projects/${projectId}/export`, { method: 'POST' });
}

export async function generateVideoMedia(payload: {
  operation?: string;
  prompt: string;
  referenceUrl?: string;
  seconds?: number;
  aspectRatio?: string;
  camera?: string;
  projectId?: number | null;
}) {
  return request<{ url: string; provider: string; model: string; seconds: number; prompt: string }>('/api/media/video', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export interface StudioApiToken {
  id: number;
  name: string;
  prefix: string;
  lastUsedAt?: string | null;
  createdAt?: string;
  revokedAt?: string | null;
}

export async function listStudioApiTokens() {
  const data = await request<{ tokens: StudioApiToken[] }>('/api/studio-api/tokens');
  return data.tokens || [];
}

export async function createStudioApiToken(name: string) {
  return request<{ id: number; name: string; prefix: string; token: string }>('/api/studio-api/tokens', {
    method: 'POST',
    body: JSON.stringify({ name })
  });
}

export async function revokeStudioApiToken(id: number) {
  return request<{ success: boolean }>(`/api/studio-api/tokens/${id}`, { method: 'DELETE' });
}

export async function fetchProjectIgnored(projectId: number) {
  const data = await request<{ urls: string[] }>(`/api/media/project/${projectId}/ignored`);
  return data.urls || [];
}

export async function ignoreProjectMedia(projectId: number, urls: string[]) {
  const data = await request<{ urls: string[] }>(`/api/media/project/${projectId}/ignored`, {
    method: 'POST',
    body: JSON.stringify({ urls })
  });
  return data.urls || [];
}

export async function clearProjectIgnored(projectId: number) {
  const data = await request<{ urls: string[] }>(`/api/media/project/${projectId}/ignored`, { method: 'DELETE' });
  return data.urls || [];
}

export async function generateAudioMedia(payload: { mood?: string; duration?: number; prompt?: string; projectId?: number | null }) {
  return request<{ url: string; provider: string; model: string; mood: string; duration: number; prompt: string }>('/api/media/audio', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}