/**
 * B-05 任务优先级队列（内存队列；持久化由 kbit_jobs 的 queued 状态 + 重启恢复承担）
 * - 优先级降序，同优先级 FIFO（依赖 V8 稳定排序）
 * - 优先级范围 -100..100
 */
function normalizePriority(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(-100, Math.min(100, Math.trunc(n)));
}

class JobQueue {
  constructor() {
    this.items = [];
  }

  size() {
    return this.items.length;
  }

  enqueue(jobId, priority = 0) {
    this.items.push({ jobId, priority: normalizePriority(priority) });
    this.items.sort((a, b) => b.priority - a.priority);
  }

  dequeue() {
    const entry = this.items.shift();
    return entry ? entry.jobId : null;
  }

  ids() {
    return this.items.map((entry) => entry.jobId);
  }

  snapshot() {
    return this.items.map((entry) => ({ ...entry }));
  }
}

module.exports = { JobQueue, normalizePriority };
