import { setTimeout as delay } from 'node:timers/promises';
import {
  DEFAULT_WATCH_INTERVAL_MS,
  ROUTES,
} from '../constants.js';
import { usageError } from '../errors.js';
import { formatNdjson, toTaskStats } from '../format.js';
import { fetchMdxpTasks } from './mdxpHelper.js';

// 构建一行统计载荷
export function buildStatsPayload(tasks, now = new Date()) {
  const stats = Array.isArray(tasks) ? tasks.map(toTaskStats) : [];
  const date = now instanceof Date ? now : new Date(now);
  return {
    type: 'stats',
    ts: date.toISOString(),
    count: stats.length,
    tasks: stats,
  };
}

// 拉取需要统计的任务（活动 + 等待/暂停）
export async function fetchStatsTasks(client) {
  const [active, waiting] = await Promise.all([
    client.post(ROUTES.activeList, {}),
    client.post(ROUTES.waitingList, {}),
  ]);
  return [
    ...(Array.isArray(active) ? active : []),
    ...(Array.isArray(waiting) ? waiting : []),
  ];
}

// 等待指定毫秒，支持中止信号
async function wait(ms, signal) {
  if (ms <= 0) return;
  try {
    await delay(ms, undefined, { signal });
  } catch (error) {
    if (signal?.aborted) return;
    throw error;
  }
}

// 以 NDJSON 流式输出任务统计
export async function runWatch(context) {
  const { options, client, write, signal } = context;
  if (!options.stats) {
    throw usageError('watch 需要 --stats 以输出 NDJSON 统计流');
  }

  const interval = Number.isFinite(options.interval)
    ? Math.max(100, options.interval)
    : DEFAULT_WATCH_INTERVAL_MS;
  const once = Boolean(options.once);
  const duration = Number.isFinite(options.duration) ? options.duration : undefined;
  const startedAt = Date.now();
  let closed = Boolean(signal?.aborted);

  // 外部中止信号用于测试或集成场景
  const stop = () => {
    closed = true;
  };
  if (signal) {
    signal.addEventListener('abort', stop, { once: true });
  }

  try {
    while (!closed) {
      if (duration !== undefined && Date.now() - startedAt >= duration) {
        break;
      }

      const tasks = context.mdxpClient
        ? [
            ...(await fetchMdxpTasks(context.mdxpClient, 'active')),
            ...(await fetchMdxpTasks(context.mdxpClient, 'waiting')),
          ]
        : await fetchStatsTasks(client);
      const now = typeof context.now === 'function' ? context.now() : new Date();
      write(formatNdjson(buildStatsPayload(tasks, now)));

      if (once) break;

      const elapsed = Date.now() - startedAt;
      const remaining =
        duration !== undefined
          ? Math.max(0, duration - elapsed)
          : interval;
      await wait(Math.min(interval, remaining), signal);
    }
  } finally {
    if (signal) {
      signal.removeEventListener('abort', stop);
    }
  }

  return 0;
}
