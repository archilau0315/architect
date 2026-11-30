import React, { useCallback, useEffect, useState } from 'react';
import { X, RefreshCw } from 'lucide-react';
import { getAgnesStatus, AgnesTrialQuota } from '../services/agnesProvider.ts';

interface Props {
  /** 'en' 显示英文，其余显示中文 */
  language?: string;
}

const TEXT = {
  zh: {
    loading: '额度加载中…',
    needLogin: '登录后显示今日额度',
    quota: (img: string, sec: string) => `今日剩余 ${img} 张图 · ${sec} 秒视频`,
    rule: '查看规则',
    title: '魔法学校 · 试用政策',
    subtitle: 'Magic School Trial Policy',
    refresh: '刷新额度',
    close: '关闭',
    items: [
      ['免费试用', '注册登录即可使用，不扣积分、不收费。'],
      ['图片额度', '每日 {img} 张（一次可选 1–4 张），按张扣除。'],
      ['视频额度', '每日 {sec} 秒（按秒扣除），失败自动退回。'],
      ['视频规格', '720P，时长 4 或 5 秒，支持文生视频与首尾帧。'],
      ['每日重置', '按自然日 0 点自动重置，未用完不累积。'],
      ['失败退回', '生成失败或排队已满时，自动退回已扣额度。'],
      ['额度用尽', '当日额度用完请明日再试，或升级正式版不限量使用。']
    ]
  },
  en: {
    loading: 'Loading quota…',
    needLogin: 'Sign in to see today’s quota',
    quota: (img: string, sec: string) => `${img} images · ${sec}s video left today`,
    rule: 'View policy',
    title: 'Magic School · Trial Policy',
    subtitle: '魔法学校 · 试用政策',
    refresh: 'Refresh quota',
    close: 'Close',
    items: [
      ['Free trial', 'Sign in and use it right away. No credits, no charge.'],
      ['Images', '{img} images per day (1–4 per request), charged per image.'],
      ['Video', '{sec} seconds per day, charged per second; refunded on failure.'],
      ['Video specs', '720P, 4 or 5 seconds, text-to-video and first/last frame.'],
      ['Daily reset', 'Resets at midnight local time. Unused quota does not roll over.'],
      ['Refund on failure', 'Failed generations or full queues automatically refund quota.'],
      ['When used up', 'Try again tomorrow, or upgrade to the paid edition for unlimited use.']
    ]
  }
};

function formatValue(value: number | null | undefined, unlimited?: boolean): string {
  if (unlimited) return '∞';
  if (value === null || value === undefined) return '—';
  return String(value);
}

const MagicSchoolPolicy: React.FC<Props> = ({ language }) => {
  const isEn = language === 'en';
  const t = isEn ? TEXT.en : TEXT.zh;
  const [quota, setQuota] = useState<AgnesTrialQuota | null>(null);
  const [loading, setLoading] = useState(false);
  const [needLogin, setNeedLogin] = useState(false);
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const status = await getAgnesStatus();
      setQuota(status.quota);
      setNeedLogin(false);
    } catch (error: any) {
      setQuota(null);
      setNeedLogin(error?.status === 401 || error?.code === 'UNAUTHORIZED');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const openPanel = () => {
    setOpen(true);
    load();
  };

  const quotaText = loading
    ? t.loading
    : needLogin
      ? t.needLogin
      : quota
        ? t.quota(
            formatValue(quota.imageRemaining, quota.imageUnlimited),
            formatValue(quota.videoRemaining, quota.videoUnlimited)
          )
        : t.needLogin;

  const imageLimit = quota?.imageLimit ?? 20;
  const videoLimit = quota?.videoLimit ?? 40;
  const items = t.items.map(([label, detail]) => [
    label,
    detail.replace('{img}', String(imageLimit)).replace('{sec}', String(videoLimit))
  ]);
  // 紫色按主题深浅自动调和，亮色模式下不会发白
  const accent = 'color-mix(in srgb, #a855f7 62%, var(--text-primary))';

  return (
    <>
      <div
        className="mt-1.5 flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-[10px]"
        style={{ color: 'var(--text-secondary)', background: 'color-mix(in srgb, #a855f7 10%, transparent)' }}
      >
        <span className="truncate">{quotaText}</span>
        <button
          type="button"
          onClick={openPanel}
          className="shrink-0 font-semibold underline decoration-dotted underline-offset-2 hover:opacity-75 transition-opacity"
          style={{ color: accent }}
        >
          {t.rule}
        </button>
      </div>

      {open && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center p-4"
          style={{ background: 'rgba(0,0,0,0.45)', backdropFilter: 'blur(4px)' }}
          onClick={() => setOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t.title}
            className="w-full max-w-md max-h-[80vh] overflow-y-auto rounded-2xl p-5 custom-scrollbar"
            style={{
              background: 'var(--bg-card, var(--bg-secondary))',
              border: '1px solid color-mix(in srgb, #a855f7 30%, var(--border-color))',
              boxShadow: '0 24px 60px rgba(0,0,0,0.28)'
            }}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-[15px] font-bold" style={{ color: 'var(--text-primary)' }}>{t.title}</h3>
                <p className="text-[10px] tracking-wide mt-0.5" style={{ color: 'var(--text-secondary)' }}>{t.subtitle}</p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={t.close}
                className="p-1.5 rounded-lg hover:opacity-60 transition-opacity"
                style={{ color: 'var(--text-secondary)' }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div
              className="mt-3 flex items-center justify-between rounded-xl px-3 py-2"
              style={{
                background: 'color-mix(in srgb, #a855f7 12%, transparent)',
                border: '1px solid color-mix(in srgb, #a855f7 28%, var(--border-color))'
              }}
            >
              <span className="text-[11px] font-semibold" style={{ color: accent }}>{quotaText}</span>
              <button
                type="button"
                onClick={load}
                aria-label={t.refresh}
                className="p-1 rounded-md hover:opacity-60 transition-opacity"
                style={{ color: accent }}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>

            <ul className="mt-3 space-y-2">
              {items.map(([label, detail]) => (
                <li key={label} className="flex gap-2 text-[11px] leading-relaxed">
                  <span
                    className="mt-[3px] w-1 h-1 rounded-full shrink-0"
                    style={{ background: accent }}
                  />
                  <span style={{ color: 'var(--text-secondary)' }}>
                    <b style={{ color: 'var(--text-primary)' }}>{label}：</b>{detail}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </>
  );
};

export default MagicSchoolPolicy;
