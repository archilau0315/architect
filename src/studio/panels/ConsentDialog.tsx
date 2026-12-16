import React, { useEffect, useState } from 'react';
import Button from '../../ui/Button';
import Dialog from '../../ui/Dialog';
import Chip from '../../ui/Chip';
import { ConsentDetails, createConsent } from '../api/studioClient';

const WARNING_TEXT: Record<string, string> = {
  FREE_ENDPOINT_DATA_NOTICE: '该服务为免费端点，输入内容可能被用于服务改进/公开，请勿发送敏感资料。',
  THIRD_PARTY_DEV_ONLY: '第三方测试通道，仅建议开发环境使用；正式环境默认关闭。',
  FALLBACK_REQUIRES_CONSENT: '回退到备用服务商需单独同意，系统不会静默切换。',
  PROJECT_REQUIRED_FOR_CONSENT: '缺少项目上下文，无法记录本次同意，请从项目内发起。'
};

const PURPOSE_TEXT: Record<string, string> = {
  chat: '对话/文本生成',
  vision: '图片识图/解读',
  image: '图片生成',
  video: '视频生成',
  audio: '音频生成',
  search: '联网搜索',
  skill_extract: '技能抽取'
};

/** 428 CONSENT_REQUIRED 时展示：范围/服务商/模型/费用，选择仅本次、本项目本用途或取消 */
const ConsentDialog: React.FC<{
  open: boolean;
  details: ConsentDetails | null;
  projectId: number | null;
  onClose: () => void;
  onGranted: () => void;
}> = ({ open, details, projectId, onClose, onGranted }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) setError('');
  }, [open]);

  if (!open || !details) return null;

  const missingContext = !projectId || !details.purpose || !details.provider || !details.model;
  const fee = details.feeEstimate != null
    ? `${details.feeEstimate} ${details.currency || 'CNY'}（估算，以服务商实际计费为准）`
    : '未提供费用估算（以服务商实际计费为准）';
  const warnings = details.warnings || [];

  const decide = async (decision: 'grant' | 'deny', ttlMinutes: number) => {
    if (decision === 'grant' && missingContext) {
      setError('缺少项目/用途/服务商/模型信息，无法记录同意。');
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
      setError(err?.message || '同意记录失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      title="数据外发确认"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" disabled={busy} onClick={() => decide('deny', 0)}>取消</Button>
          <Button variant="tonal" loading={busy} disabled={missingContext} onClick={() => decide('grant', 0)}>本项目本用途允许</Button>
          <Button variant="primary" loading={busy} disabled={missingContext} onClick={() => decide('grant', 15)}>仅本次允许</Button>
        </>
      }
    >
      <p className="kb-body" style={{ marginTop: 0, fontSize: 13 }}>
        本次操作需要把项目资料发送给外部模型，请确认数据范围、服务商与费用。
      </p>
      <div style={{ display: 'grid', gap: 6, fontSize: 13 }}>
        <div><span className="kb-caption">用途：</span>{PURPOSE_TEXT[details.purpose] || details.purpose}</div>
        <div><span className="kb-caption">服务商 / 模型：</span>{details.provider} / {details.model}</div>
        <div><span className="kb-caption">费用：</span>{fee}</div>
        {details.isFreeEndpoint && <Chip tone="warn">免费端点</Chip>}
      </div>

      {warnings.length > 0 && (
        <div style={{ marginTop: 10, padding: '8px 10px', borderRadius: 8, background: 'var(--kb-surface-2)', display: 'grid', gap: 4 }}>
          {warnings.map((w) => (
            <span key={w} className="kb-caption" style={{ color: 'var(--kb-warn, #b45309)' }}>• {WARNING_TEXT[w] || w}</span>
          ))}
        </div>
      )}

      <div style={{ marginTop: 10 }}>
        <span className="kb-caption">外发范围</span>
        <pre style={{ margin: '4px 0', padding: 8, background: 'var(--kb-surface-2)', borderRadius: 8, fontSize: 11.5, maxHeight: 180, overflow: 'auto', whiteSpace: 'pre-wrap' }}>
          {JSON.stringify(details.scopeSummary || {}, null, 2)}
        </pre>
      </div>
      {details.dataSummary && Object.keys(details.dataSummary).length > 0 && (
        <details>
          <summary className="kb-caption">附加数据说明</summary>
          <pre style={{ margin: '4px 0', fontSize: 11.5, whiteSpace: 'pre-wrap' }}>{JSON.stringify(details.dataSummary, null, 2)}</pre>
        </details>
      )}

      <p className="kb-caption" style={{ marginTop: 10, marginBottom: 0 }}>
        「仅本次」15 分钟内有效；「本项目本用途」长期有效，可在项目数据外发记录中撤销。本地合成任务不需要此确认。
      </p>
      {error && <p className="kb-caption" style={{ color: 'var(--kb-err, #b91c1c)', marginBottom: 0 }}>{error}</p>}
    </Dialog>
  );
};

export default ConsentDialog;
