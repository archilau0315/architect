import React, { useEffect, useState } from 'react';
import Button from '../../ui/Button';
import Dialog from '../../ui/Dialog';
import Chip from '../../ui/Chip';
import { useStudioUi } from '../ui/theme';
import { ConsentDetails, createConsent } from '../api/studioClient';

/** 面板内固定文案，中英各一份 */
const TEXT = {
  zh: {
    title: '数据外发确认',
    cancel: '取消',
    allowProject: '本项目本用途允许',
    allowOnce: '仅本次允许',
    intro: '本次操作需要把项目资料发送给外部模型，请确认数据范围、服务商与费用。',
    purposeLabel: '用途：',
    providerLabel: '服务商 / 模型：',
    feeLabel: '费用：',
    freeEndpoint: '免费端点',
    scopeLabel: '外发范围',
    dataSummaryLabel: '附加数据说明',
    footer: '「仅本次」15 分钟内有效；「本项目本用途」长期有效，可在项目数据外发记录中撤销。本地合成任务不需要此确认。',
    missingContext: '缺少项目/用途/服务商/模型信息，无法记录同意。',
    consentFailed: '同意记录失败'
  },
  en: {
    title: 'Confirm data sharing',
    cancel: 'Cancel',
    allowProject: 'Allow for this project & purpose',
    allowOnce: 'Allow once',
    intro: 'This action sends project data to an external model. Please review the data scope, provider and cost.',
    purposeLabel: 'Purpose:',
    providerLabel: 'Provider / model:',
    feeLabel: 'Cost:',
    freeEndpoint: 'Free endpoint',
    scopeLabel: 'Data scope',
    dataSummaryLabel: 'Additional data details',
    footer: '"Allow once" stays valid for 15 minutes. "Allow for this project & purpose" stays active until you revoke it under the project data-sharing records. Local synthesis tasks do not need this confirmation.',
    missingContext: 'Project, purpose, provider or model is missing, so consent cannot be recorded.',
    consentFailed: 'Could not record consent'
  }
};

/** 网关告警码 → 提示文案（中英各一份） */
const WARNING_TEXT: Record<string, { zh: string; en: string }> = {
  FREE_ENDPOINT_DATA_NOTICE: {
    zh: '该服务为免费端点，输入内容可能被用于服务改进/公开，请勿发送敏感资料。',
    en: 'This is a free endpoint: inputs may be used to improve or publish the service. Do not send sensitive data.'
  },
  THIRD_PARTY_DEV_ONLY: {
    zh: '第三方测试通道，仅建议开发环境使用；正式环境默认关闭。',
    en: 'Third-party trial channel, intended for development only; disabled by default in production.'
  },
  FALLBACK_REQUIRES_CONSENT: {
    zh: '回退到备用服务商需单独同意，系统不会静默切换。',
    en: 'Falling back to a backup provider needs separate consent; the system never switches silently.'
  },
  PROJECT_REQUIRED_FOR_CONSENT: {
    zh: '缺少项目上下文，无法记录本次同意，请从项目内发起。',
    en: 'Project context is missing, so this consent cannot be recorded. Start again from inside a project.'
  }
};

/** 用途码 → 名称（中英各一份） */
const PURPOSE_TEXT: Record<string, { zh: string; en: string }> = {
  chat: { zh: '对话/文本生成', en: 'Chat / text generation' },
  vision: { zh: '图片识图/解读', en: 'Image understanding' },
  image: { zh: '图片生成', en: 'Image generation' },
  video: { zh: '视频生成', en: 'Video generation' },
  audio: { zh: '音频生成', en: 'Audio generation' },
  search: { zh: '联网搜索', en: 'Web search' },
  skill_extract: { zh: '技能抽取', en: 'Skill extraction' }
};

/** 428 CONSENT_REQUIRED 时展示：范围/服务商/模型/费用，选择仅本次、本项目本用途或取消 */
const ConsentDialog: React.FC<{
  open: boolean;
  details: ConsentDetails | null;
  projectId: number | null;
  onClose: () => void;
  onGranted: () => void;
}> = ({ open, details, projectId, onClose, onGranted }) => {
  const { lang } = useStudioUi();
  const zh = lang === 'zh';
  const s = TEXT[zh ? 'zh' : 'en'];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) setError('');
  }, [open]);

  if (!open || !details) return null;

  const purposeEntry = details.purpose ? PURPOSE_TEXT[details.purpose] : undefined;
  const purposeText = purposeEntry ? (zh ? purposeEntry.zh : purposeEntry.en) : details.purpose;
  const missingContext = !projectId || !details.purpose || !details.provider || !details.model;
  const fee = details.feeEstimate != null
    ? (zh
      ? `${details.feeEstimate} ${details.currency || 'CNY'}（估算，以服务商实际计费为准）`
      : `${details.feeEstimate} ${details.currency || 'CNY'} (estimate; actual billing follows the provider)`)
    : (zh ? '未提供费用估算（以服务商实际计费为准）' : 'No cost estimate provided (actual billing follows the provider)');
  const warnings = details.warnings || [];

  const decide = async (decision: 'grant' | 'deny', ttlMinutes: number) => {
    if (decision === 'grant' && missingContext) {
      setError(s.missingContext);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await createConsent({
        projectId: projectId as number,
        purpose: details.purpose,
        provider: details.provider,
        model: details.model,
        scopeSummary: details.scopeSummary || {},
        dataSummary: details.dataSummary || {},
        isFreeEndpoint: Boolean(details.isFreeEndpoint),
        feeEstimate: details.feeEstimate ?? null,
        currency: details.currency || 'CNY',
        decision,
        ttlMinutes
      });
      if (decision === 'grant') onGranted();
      else onClose();
    } catch (err: any) {
      setError(err?.message || s.consentFailed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      title={s.title}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" disabled={busy} onClick={() => decide('deny', 0)}>{s.cancel}</Button>
          <Button variant="tonal" loading={busy} disabled={missingContext} onClick={() => decide('grant', 0)}>{s.allowProject}</Button>
          <Button variant="primary" loading={busy} disabled={missingContext} onClick={() => decide('grant', 15)}>{s.allowOnce}</Button>
        </>
      }
    >
      <p className="kb-body" style={{ marginTop: 0, fontSize: 13 }}>
        {s.intro}
      </p>
      <div style={{ display: 'grid', gap: 6, fontSize: 13 }}>
        <div><span className="kb-caption">{s.purposeLabel}</span>{purposeText}</div>
        <div><span className="kb-caption">{s.providerLabel}</span>{details.provider} / {details.model}</div>
        <div><span className="kb-caption">{s.feeLabel}</span>{fee}</div>
        {details.isFreeEndpoint && <Chip tone="warn">{s.freeEndpoint}</Chip>}
      </div>

      {warnings.length > 0 && (
        <div style={{ marginTop: 10, padding: '8px 10px', borderRadius: 8, background: 'var(--kb-surface-2)', display: 'grid', gap: 4 }}>
          {warnings.map((w) => (
            <span key={w} className="kb-caption" style={{ color: 'var(--kb-warn, #b45309)' }}>
              • {WARNING_TEXT[w] ? (zh ? WARNING_TEXT[w].zh : WARNING_TEXT[w].en) : w}
            </span>
          ))}
        </div>
      )}

      <div style={{ marginTop: 10 }}>
        <span className="kb-caption">{s.scopeLabel}</span>
        <pre style={{ margin: '4px 0', padding: 8, background: 'var(--kb-surface-2)', borderRadius: 8, fontSize: 11.5, maxHeight: 180, overflow: 'auto', whiteSpace: 'pre-wrap' }}>
          {JSON.stringify(details.scopeSummary || {}, null, 2)}
        </pre>
      </div>
      {details.dataSummary && Object.keys(details.dataSummary).length > 0 && (
        <details>
          <summary className="kb-caption">{s.dataSummaryLabel}</summary>
          <pre style={{ margin: '4px 0', fontSize: 11.5, whiteSpace: 'pre-wrap' }}>{JSON.stringify(details.dataSummary, null, 2)}</pre>
        </details>
      )}

      <p className="kb-caption" style={{ marginTop: 10, marginBottom: 0 }}>
        {s.footer}
      </p>
      {error && <p className="kb-caption" style={{ color: 'var(--kb-err, #b91c1c)', marginBottom: 0 }}>{error}</p>}
    </Dialog>
  );
};

export default ConsentDialog;
