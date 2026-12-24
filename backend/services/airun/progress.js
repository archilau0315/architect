/**
 * airun · 进度广播
 * 任务执行过程中的 SSE 订阅与事件推送，供 /api/jobs/:id/events 使用
 */
const listeners = new Map(); // jobId -> Set<res>

function emit(jobId, event, payload) {
  const set = listeners.get(jobId);
  if (!set) return;
  set.forEach((res) => {
    try {
      res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    } catch {
      /* 连接已断开，由 close 事件清理 */
    }
  });
}

function subscribe(jobId, res) {
  if (!listeners.has(jobId)) listeners.set(jobId, new Set());
  listeners.get(jobId).add(res);
  return () => {
    const set = listeners.get(jobId);
    if (!set) return;
    set.delete(res);
    if (set.size === 0) listeners.delete(jobId);
  };
}

module.exports = { emit, subscribe };
