/**
 * 进程内任务队列：限制并发数、控制发起间隔、排队超时，并在上游限流时退避重试。
 * 说明：队列只在当前 Node 进程内生效，多实例部署时每个进程独立计数。
 */

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function toInt(value, fallback, min) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < min) return fallback;
  return Math.floor(n);
}

function queueError(code, message, status) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  return error;
}

class TaskQueue {
  constructor(options = {}) {
    this.name = options.name || 'default';
    this.maxConcurrent = toInt(options.maxConcurrent, 2, 1);
    this.minIntervalMs = toInt(options.minIntervalMs, 1500, 0);
    this.maxQueue = toInt(options.maxQueue, 50, 1);
    this.waitTimeoutMs = toInt(options.waitTimeoutMs, 120000, 1000);
    this.maxRetries = toInt(options.maxRetries, 2, 0);

    this.running = 0;
    this.queue = [];
    this.lastDispatchAt = 0;
    this.timer = null;
  }

  get stats() {
    return {
      name: this.name,
      running: this.running,
      queued: this.queue.length,
      maxConcurrent: this.maxConcurrent,
      minIntervalMs: this.minIntervalMs
    };
  }

  /**
   * 入队执行。队列已满时立即拒绝；排队超时后从队列移除并拒绝。
   */
  run(taskFn, meta = {}) {
    if (this.queue.length >= this.maxQueue) {
      return Promise.reject(
        queueError('QUEUE_FULL', '当前生成请求较多，请稍后重试', 503)
      );
    }

    return new Promise((resolve, reject) => {
      const item = {
        taskFn,
        meta,
        resolve,
        reject,
        started: false,
        settled: false,
        enqueuedAt: Date.now(),
        timer: null
      };

      item.timer = setTimeout(() => {
        if (item.started || item.settled) return;
        item.settled = true;
        const index = this.queue.indexOf(item);
        if (index >= 0) this.queue.splice(index, 1);
        reject(
          queueError(
            'QUEUE_TIMEOUT',
            '排队时间过长，请稍后重试',
            503
          )
        );
      }, this.waitTimeoutMs);

      this.queue.push(item);
      this._pump();
    });
  }

  _pump() {
    if (this.timer) return;

    while (this.running < this.maxConcurrent && this.queue.length > 0) {
      const wait = this.lastDispatchAt + this.minIntervalMs - Date.now();
      if (wait > 0) {
        this.timer = setTimeout(() => {
          this.timer = null;
          this._pump();
        }, wait);
        return;
      }

      const item = this.queue.shift();
      if (item.settled) continue;

      clearTimeout(item.timer);
      item.started = true;
      this.lastDispatchAt = Date.now();
      this.running += 1;
      this._execute(item);
    }
  }

  async _execute(item) {
    try {
      const result = await this._withRetry(item.taskFn);
      if (!item.settled) item.resolve(result);
    } catch (error) {
      if (!item.settled) item.reject(error);
    } finally {
      this.running -= 1;
      this._pump();
    }
  }

  /**
   * 只对上游限流/繁忙做指数退避重试，其它错误直接抛出。
   */
  async _withRetry(taskFn) {
    let attempt = 0;
    while (true) {
      try {
        return await taskFn();
      } catch (error) {
        const retryable = error && (
          error.code === 'AGNES_RATE_LIMITED' ||
          error.code === 'AGNES_BUSY' ||
          error.code === 'AGNES_VIDEO_QUEUE_FULL'
        );
        if (!retryable || attempt >= this.maxRetries) throw error;

        attempt += 1;
        const delay = Math.min(30000, 2000 * Math.pow(2, attempt - 1));
        await sleep(delay);
      }
    }
  }
}

// Agnes 图片生成队列：默认并发 2、间隔 1.5 秒（约 40 次/分钟），可用环境变量调整
const agnesImageQueue = new TaskQueue({
  name: 'agnes-image',
  maxConcurrent: process.env.AGNES_IMAGE_MAX_CONCURRENCY,
  minIntervalMs: process.env.AGNES_IMAGE_MIN_INTERVAL_MS,
  maxQueue: process.env.AGNES_IMAGE_QUEUE_MAX,
  waitTimeoutMs: process.env.AGNES_IMAGE_QUEUE_WAIT_MS,
  maxRetries: process.env.AGNES_IMAGE_MAX_RETRIES
});

// Agnes 视频创建队列：单并发，避免免费队列被瞬间打满
const agnesVideoQueue = new TaskQueue({
  name: 'agnes-video',
  maxConcurrent: 1,
  minIntervalMs: process.env.AGNES_VIDEO_MIN_INTERVAL_MS || 1500,
  maxQueue: process.env.AGNES_VIDEO_QUEUE_MAX || 20,
  waitTimeoutMs: process.env.AGNES_VIDEO_QUEUE_WAIT_MS || 120000,
  maxRetries: process.env.AGNES_VIDEO_MAX_RETRIES || 2
});

module.exports = {
  TaskQueue,
  agnesImageQueue,
  agnesVideoQueue
};
