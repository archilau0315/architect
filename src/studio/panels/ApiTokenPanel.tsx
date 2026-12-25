import React, { useEffect, useState } from 'react';
import Button from '../../ui/Button';
import Textarea from '../../ui/Textarea';
import TextField from '../../ui/TextField';
import { useStudioUi } from '../ui/theme';
import {
  StudioApiToken,
  createStudioApiToken,
  listStudioApiTokens,
  revokeStudioApiToken
} from '../api/studioClient';

/** 面板内固定文案，中英各一份 */
const TEXT = {
  zh: {
    title: '外部 Agent API（P15）',
    subtitlePre: '外部 Skill / Agent 用 ',
    subtitlePost: ' 调用工作室；见 DOCS/studio-api.md。',
    namePlaceholder: 'token 名称',
    defaultName: '外部 Agent',
    create: '生成 Token',
    copy: '复制 Token',
    created: '已生成。token 只显示这一次，请复制保存。',
    createFailed: '生成失败',
    nameRequired: '先填一个名称',
    revoke: '撤销',
    revoked: '已撤销',
    revokedSuffix: '（已撤销）',
    revokeFailed: '撤销失败',
    copied: '已复制到剪贴板',
    copyFailed: '复制失败，请手动选中复制',
    loadFailed: '加载失败',
    empty: '还没有外部 token。'
  },
  en: {
    title: 'External Agent API (P15)',
    subtitlePre: 'External skills / agents call Studio with ',
    subtitlePost: '; see DOCS/studio-api.md.',
    namePlaceholder: 'Token name',
    defaultName: 'External Agent',
    create: 'Create token',
    copy: 'Copy token',
    created: 'Created. The token is shown only once — copy and store it now.',
    createFailed: 'Could not create token',
    nameRequired: 'Enter a name first',
    revoke: 'Revoke',
    revoked: 'Revoked',
    revokedSuffix: ' (revoked)',
    revokeFailed: 'Could not revoke token',
    copied: 'Copied to clipboard',
    copyFailed: 'Copy failed, please select and copy manually',
    loadFailed: 'Failed to load tokens',
    empty: 'No external tokens yet.'
  }
};

/**
 * 外部 Agent API Token：生成一次显示、复制、撤销
 */
const ApiTokenPanel: React.FC = () => {
  const { lang } = useStudioUi();
  const zh = lang === 'zh';
  const s = TEXT[zh ? 'zh' : 'en'];
  const [tokens, setTokens] = useState<StudioApiToken[]>([]);
  const [name, setName] = useState(s.defaultName);
  const [freshToken, setFreshToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const load = () => {
    listStudioApiTokens().then(setTokens).catch((err: any) => setMessage(err?.message || s.loadFailed));
  };

  useEffect(() => {
    load();
  }, []);

  const create = async () => {
    if (!name.trim()) {
      setMessage(s.nameRequired);
      return;
    }
    setBusy(true);
    try {
      const created = await createStudioApiToken(name.trim());
      setFreshToken(created.token);
      setName(s.defaultName);
      setMessage(s.created);
      load();
    } catch (err: any) {
      setMessage(err?.message || s.createFailed);
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (id: number) => {
    setBusy(true);
    try {
      await revokeStudioApiToken(id);
      setMessage(s.revoked);
      load();
    } catch (err: any) {
      setMessage(err?.message || s.revokeFailed);
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(freshToken);
      setMessage(s.copied);
    } catch {
      setMessage(s.copyFailed);
    }
  };

  return (
    <div className={`mt-3 rounded-xl border p-2.5 ${'kb-card'}`} style={{ borderColor: 'var(--kb-line)' }}>
      <div className="kb-label" style={{ marginBottom: 6 }}>{s.title}</div>
      <div className="kb-caption" style={{ marginBottom: 8 }}>
        {s.subtitlePre}<code>X-Studio-Api-Key</code>{s.subtitlePost}
      </div>

      <div style={{ display: 'flex', gap: 6 }}>
        <TextField
          className="flex-1"
          style={{ height: 32, fontSize: 12 }}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={s.namePlaceholder}
        />
        <Button size="sm" loading={busy} onClick={create}>{s.create}</Button>
      </div>

      {freshToken && (
        <div style={{ marginTop: 8 }}>
          <Textarea
            readOnly
            style={{ height: 52, fontSize: 11, wordBreak: 'break-all' }}
            value={freshToken}
            onFocus={(e) => e.currentTarget.select()}
          />
          <Button size="sm" variant="ghost" onClick={copy} style={{ marginTop: 4 }}>{s.copy}</Button>
        </div>
      )}

      {message && <div className="kb-caption" style={{ marginTop: 6 }}>{message}</div>}

      <div style={{ marginTop: 8, display: 'grid', gap: 6 }}>
        {tokens.map((token) => (
          <div key={token.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11.5 }}>
            <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {token.name} · {token.prefix}…{token.revokedAt ? s.revokedSuffix : ''}
            </span>
            {!token.revokedAt && (
              <Button size="sm" variant="ghost" loading={busy} onClick={() => revoke(token.id)}>{s.revoke}</Button>
            )}
          </div>
        ))}
        {tokens.length === 0 && <div className="kb-caption">{s.empty}</div>}
      </div>
    </div>
  );
};

export default ApiTokenPanel;
