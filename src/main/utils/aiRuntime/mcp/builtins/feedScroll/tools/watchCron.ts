// info feed_watch 的 cron 参数与展示辅助
import type { FeedWatchEntry } from '../types';

// info Gateway cron 任务最小形状
export interface CronJob {
  id: string;
  name?: string;
  enabled?: boolean;
  state?: {
    nextRunAtMs?: number;
    lastRunAtMs?: number;
    lastStatus?: string;
    lastError?: string;
  };
}

// info 订阅任务名前缀（用于在 cron 列表里识别）
export const JOB_PREFIX = 'feed-watch:';

/** 构造定时刷唤醒提示词 */
export function buildWatchMessage(watchId: string, source: string, query: string): string {
  const target = `${source}${query ? ` · ${query}` : ''}`;
  return `到点刷帖了（${target}）：先调用 feed_watch(action=tick, id=${watchId})。` +
    '只有 tick 返回「可以刷」时才继续；返回跳过就什么都不做。' +
    `可以刷时用 feed_scroll(${source === 'auto' ? '' : `source=${source}`}${query ? `${source === 'auto' ? '' : ', '}query=${query}` : ''}) 刷一轮。` +
    '只挑真正有意思的，一次最多发一条：用 feed_share 准备封面和分享文案。' +
    '当前会话提供 send_file_to_channel 时把封面发出去；否则用 notify 发一条简短推荐（标题 + 链接 + 你自己的一两句话，不要贴本地路径）。' +
    '如果这个定时任务配置了渠道投递，就把推荐写成最终回复，交给调度器投递。刷不到有意思的就什么都不发，也不用解释。';
}

/** 构造 cron 任务公共参数 */
export function buildCronParams(
  watchId: string,
  entry: Pick<FeedWatchEntry, 'source' | 'query' | 'everyMinutes' | 'agentId'>,
  delivery: Record<string, unknown>,
): Record<string, unknown> {
  return {
    name: `${JOB_PREFIX}${watchId}`,
    schedule: { kind: 'interval', everyMs: entry.everyMinutes * 60_000 },
    payload: { kind: 'agentTurn', message: buildWatchMessage(watchId, entry.source, entry.query) },
    enabled: true,
    wakeMode: 'next-heartbeat',
    sessionTarget: 'isolated',
    agentId: entry.agentId,
    delivery,
  };
}

/** 把 cron 任务状态拼成一行展示 */
export function jobStateText(job: CronJob | undefined): string {
  if (!job) return 'cron 里没找到任务';
  if (job.enabled === false) return 'cron 已停用';
  const next = job.state?.nextRunAtMs
    ? new Date(job.state.nextRunAtMs).toLocaleString('zh-CN', { hour12: false })
    : '待定';
  const last = job.state?.lastRunAtMs
    ? new Date(job.state.lastRunAtMs).toLocaleString('zh-CN', { hour12: false })
    : '还没跑过';
  const status = job.state?.lastStatus ? ` · 上次 ${job.state.lastStatus}` : '';
  const error = job.state?.lastError ? ` · ${job.state.lastError}` : '';
  return `下次 ${next} · 上次 ${last}${status}${error}`;
}
