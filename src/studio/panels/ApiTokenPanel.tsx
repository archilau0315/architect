import React, { useEffect, useState } from 'react';
import Button from '../../ui/Button';
import Textarea from '../../ui/Textarea';
import TextField from '../../ui/TextField';
import {
  StudioApiToken,
  createStudioApiToken,
  listStudioApiTokens,
  revokeStudioApiToken
} from '../api/studioClient';

/**
 * 外部 Agent API Token：生成一次显示、复制、撤销
 */
const ApiTokenPanel: React.FC = () => {
  const [tokens, setTokens] = useState<StudioApiToken[]>([]);
  const [name, setName] = useState('外部 Agent');
  const [freshToken, setFreshToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const load = () => {
    listStudioApiTokens().then(setTokens).catch((err: any) => setMessage(err?.message || '加载失败'));
  };

  useEffect(() => {
    load();
  }, []);

  const create = async () => {
    if (!name.trim()) {
      setMessage('先填一个名称');
      return;
    }
    setBusy(true);
    try {
      const created = await createStudioApiToken(name.trim());
      setFreshToken(created.token);
      setName('外部 Agent');
      setMessage('已生成。token 只显示这一次，请复制保存。');
      load();
    } catch (err: any) {
      setMessage(err?.message || '生成失败');
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (id: number) => {
    setBusy(true);
    try {
      await revokeStudioApiToken(id);
      setMessage('已撤销');
      load();
    } catch (err: any) {
      setMessage(err?.message || '撤销失败');
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(freshToken);
      setMessage('已复制到剪贴板');
    } catch {
      setMessage('复制失败，请手动选中复制');
    }
  };

  return (
    <div className={`mt-3 rounded-xl border p-2.5 ${'kb-card'}`} style={{ borderColor: 'var(--kb-line)' }}>
      <div className="kb-label" style={{ marginBottom: 6 }}>外部 Agent API（P15）</div>
      <div className="kb-caption" style={{ marginBottom: 8 }}>
        外部 Skill / Agent 用 <code>X-Studio-Api-Key</code> 调用工作室；见 DOCS/studio-api.md。
      </div>

      <div style={{ display: 'flex', gap: 6 }}>
        <TextField
          className="flex-1"
          style={{ height: 32, fontSize: 12 }}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="token 名称"
        />
        <Button size="sm" loading={busy} onClick={create}>生成 Token</Button>
      </div>

      {freshToken && (
        <div style={{ marginTop: 8 }}>
          <Textarea
            readOnly
            style={{ height: 52, fontSize: 11, wordBreak: 'break-all' }}
            value={freshToken}
            onFocus={(e) => e.currentTarget.select()}
          />
          <Button size="sm" variant="ghost" onClick={copy} style={{ marginTop: 4 }}>复制 Token</Button>
        </div>
      )}

      {message && <div className="kb-caption" style={{ marginTop: 6 }}>{message}</div>}

      <div style={{ marginTop: 8, display: 'grid', gap: 6 }}>
        {tokens.map((token) => (
          <div key={token.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11.5 }}>
            <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {token.name} · {token.prefix}…{token.revokedAt ? '（已撤销）' : ''}
            </span>
            {!token.revokedAt && (
              <Button size="sm" variant="ghost" loading={busy} onClick={() => revoke(token.id)}>撤销</Button>
            )}
          </div>
        ))}
        {tokens.length === 0 && <div className="kb-caption">还没有外部 token。</div>}
      </div>
    </div>
  );
};

export default ApiTokenPanel;
