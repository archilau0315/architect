import React, { useEffect, useState } from 'react';
import ConsentDialog from './ConsentDialog';
import { ConsentDetails } from '../api/studioClient';

type Pending = { details: ConsentDetails; resolve: (granted: boolean) => void };

/**
 * 全局同意接管：任何 studioClient 请求收到 428 CONSENT_REQUIRED（带 projectId）时弹出。
 * 用户同意并成功记录后 resolve(true)，请求层自动重试一次；取消/拒绝则 resolve(false)。
 */
const ConsentGate: React.FC = () => {
  const [pending, setPending] = useState<Pending | null>(null);

  useEffect(() => {
    (window as any).__studioConsentReady = true;
    const handler = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (!detail?.details?.required || !detail?.details?.projectId || typeof detail.resolve !== 'function') return;
      setPending({ details: detail.details, resolve: detail.resolve });
    };
    window.addEventListener('studio:consent-required', handler);
    return () => {
      (window as any).__studioConsentReady = false;
      window.removeEventListener('studio:consent-required', handler);
    };
  }, []);

  if (!pending) return null;

  const settle = (granted: boolean) => {
    const current = pending;
    setPending(null);
    current.resolve(granted);
  };

  return (
    <ConsentDialog
      open
      details={pending.details}
      projectId={Number(pending.details.projectId) || null}
      onClose={() => settle(false)}
      onGranted={() => settle(true)}
    />
  );
};

export default ConsentGate;
