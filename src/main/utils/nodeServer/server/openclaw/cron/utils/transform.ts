import type {
  CronDelivery,
  CronJob,
  CronLastRun,
  CronTarget,
  GatewayCronJob,
} from '../types';
import { toUiChannelType } from '../../../../../openclaw/utils/channel-alias';
import { normalizeCronDelivery } from './normalize';

/**
 * 规范化时间戳为毫秒
 * 自动检测秒级时间戳（< 1e12）并转换为毫秒
 * @param value 原始时间戳值
 * @returns 毫秒时间戳或 undefined
 */
function normalizeTimestampMs(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value < 1e12 ? value * 1000 : value;
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return undefined;
}

/**
 * 安全将毫秒时间戳转换为 ISO 字符串
 * 处理 undefined、NaN、Infinity 等非法值，避免 RangeError
 * @param value 毫秒时间戳
 * @param fallback 转换失败时的回退值，默认为空字符串避免误导
 * @returns ISO 格式时间字符串或回退值
 */
function safeToISOString(value: unknown, fallback: string = ''): string {
  const ms = normalizeTimestampMs(value);
  if (ms !== undefined && ms > 0) {
    try {
      return new Date(ms).toISOString();
    } catch {
      return fallback;
    }
  }
  return fallback;
}

/**
 * 安全将可选毫秒时间戳转换为 ISO 字符串
 * 值不存在或非法时返回 undefined
 * @param value 可选的毫秒时间戳
 * @returns ISO 格式时间字符串或 undefined
 */
function safeOptionalToISOString(value: unknown): string | undefined {
  const ms = normalizeTimestampMs(value);
  if (ms !== undefined && ms > 0) {
    try {
      return new Date(ms).toISOString();
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/**
 * 将 Gateway 格式的 Cron 任务转换为前端友好格式
 * @param job Gateway 返回的 Cron 任务数据
 * @returns 转换后的前端友好 Cron 任务格式
 */
export function transformCronJob(job: GatewayCronJob): CronJob {
  // 提取消息内容，优先使用 message，其次使用 text
  const message = job.payload?.message || job.payload?.text || '';

  // 规范化投递配置
  const gatewayDelivery = normalizeCronDelivery(job.delivery);

  // 将 Gateway 渠道类型转换为 UI 渠道类型
  const channelType = gatewayDelivery.channel
    ? toUiChannelType(gatewayDelivery.channel)
    : undefined;

  // 构建前端投递配置，使用 UI 渠道类型
  const delivery: CronDelivery = channelType
    ? { ...gatewayDelivery, channel: channelType }
    : gatewayDelivery;

  // 构建投递目标信息
  const target: CronTarget | undefined = channelType
    ? {
        channelType,
        channelId: delivery.accountId || gatewayDelivery.channel || '',
        channelName: channelType,
        recipient: delivery.to,
      }
    : undefined;

  // 构建上次运行信息（安全处理时间戳）
  const lastRunTime = safeOptionalToISOString(job.state?.lastRunAtMs);
  const lastRun: CronLastRun | undefined = lastRunTime
    ? {
        time: lastRunTime,
        success: job.state.lastStatus === 'ok',
        error: job.state.lastError,
        duration: job.state.lastDurationMs,
      }
    : undefined;

  // 构建下次运行时间（安全处理时间戳）
  const nextRun = safeOptionalToISOString(job.state?.nextRunAtMs);

  return {
    id: job.id,
    name: job.name,
    message,
    schedule: job.schedule,
    delivery,
    target,
    /* 提取关联的 Agent ID */
    agentId: job.agentId || undefined,
    enabled: job.enabled,
    createdAt: safeToISOString(job.createdAtMs),
    updatedAt: safeToISOString(job.updatedAtMs),
    lastRun,
    nextRun,
  };
}
