import type { CronDelivery, CronSchedule } from '../types';
import { toOpenClawChannelType } from '../../../../../openclaw/utils/channel-alias';

/** JSON 记录类型 */
type JsonRecord = Record<string, unknown>;

/**
 * 将 UI 传入的调度（纯 cron 字符串或结构化 CronSchedule）归一化为 Gateway 期望的结构化形式。
 * 纯字符串转为 cron 调度；结构化 at / every / cron 对象在最小形状检查后透传。
 * @param schedule UI 传入的调度值
 * @returns 归一化后的结构化 CronSchedule
 */
export function normalizeScheduleInput(schedule: unknown): CronSchedule {
  // 纯 cron 表达式字符串 → cron 调度
  if (typeof schedule === 'string') {
    return { kind: 'cron', expr: schedule };
  }
  if (schedule && typeof schedule === 'object') {
    const record = schedule as JsonRecord;
    // 单次任务：指定执行时间
    if (record.kind === 'at' && typeof record.at === 'string' && record.at.trim()) {
      return { kind: 'at', at: record.at };
    }
    // 间隔任务：固定毫秒间隔
    if (record.kind === 'every' && typeof record.everyMs === 'number' && Number.isFinite(record.everyMs)) {
      return {
        kind: 'every',
        everyMs: record.everyMs,
        ...(typeof record.anchorMs === 'number' ? { anchorMs: record.anchorMs } : {}),
      };
    }
    // 周期任务：cron 表达式（可选时区）
    if (record.kind === 'cron' && typeof record.expr === 'string') {
      return {
        kind: 'cron',
        expr: record.expr,
        ...(typeof record.tz === 'string' && record.tz ? { tz: record.tz } : {}),
      };
    }
  }
  throw new Error('Invalid schedule: expected a cron expression string or a CronSchedule object');
}

/**
 * 规范化 Cron 任务投递配置
 * @param rawDelivery 原始投递配置数据
 * @param fallbackMode 默认投递模式，默认为 'none'
 * @returns 规范化后的投递配置
 */
export function normalizeCronDelivery(
  rawDelivery: unknown,
  fallbackMode: CronDelivery['mode'] = 'none',
): CronDelivery {
  // 如果原始数据无效，返回默认配置
  if (!rawDelivery || typeof rawDelivery !== 'object') {
    return { mode: fallbackMode };
  }

  const delivery = rawDelivery as JsonRecord;

  // 提取并规范化投递模式
  const mode = typeof delivery.mode === 'string' && delivery.mode.trim()
    ? delivery.mode.trim()
    : fallbackMode;

  // 提取并转换渠道类型为 OpenClaw 格式
  const channel = typeof delivery.channel === 'string' && delivery.channel.trim()
    ? toOpenClawChannelType(delivery.channel.trim())
    : undefined;

  // 提取接收者
  const to = typeof delivery.to === 'string' && delivery.to.trim()
    ? delivery.to.trim()
    : undefined;

  // 提取账户 ID
  const accountId = typeof delivery.accountId === 'string' && delivery.accountId.trim()
    ? delivery.accountId.trim()
    : undefined;

  // 如果是 announce 模式但没有渠道，返回 none 模式
  if (mode === 'announce' && !channel) {
    return { mode: 'none' };
  }

  return {
    mode,
    ...(channel ? { channel } : {}),
    ...(to ? { to } : {}),
    ...(accountId ? { accountId } : {}),
  };
}

/**
 * 规范化 Cron 任务投递配置补丁
 * 用于更新操作时处理部分投递配置字段
 * @param rawDelivery 原始投递配置补丁数据
 * @returns 规范化后的投递配置补丁
 */
export function normalizeCronDeliveryPatch(rawDelivery: unknown): Record<string, unknown> {
  // 如果原始数据无效，返回空对象
  if (!rawDelivery || typeof rawDelivery !== 'object') {
    return {};
  }

  const delivery = rawDelivery as JsonRecord;
  const patch: Record<string, unknown> = {};

  // 处理投递模式
  if ('mode' in delivery) {
    patch.mode = typeof delivery.mode === 'string' && delivery.mode.trim()
      ? delivery.mode.trim()
      : 'none';
  }

  // 处理渠道类型，转换为 OpenClaw 格式
  if ('channel' in delivery) {
    patch.channel = typeof delivery.channel === 'string' && delivery.channel.trim()
      ? toOpenClawChannelType(delivery.channel.trim())
      : '';
  }

  // 处理接收者
  if ('to' in delivery) {
    patch.to = typeof delivery.to === 'string' ? delivery.to : '';
  }

  // 处理账户 ID
  if ('accountId' in delivery) {
    patch.accountId = typeof delivery.accountId === 'string' ? delivery.accountId : '';
  }

  return patch;
}
