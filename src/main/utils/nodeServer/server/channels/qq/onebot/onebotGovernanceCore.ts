// src/main/utils/nodeServer/server/channels/qq/onebot/onebotGovernanceCore.ts
// info OneBot 群治理纯核心：刷屏滑动窗口 / 敏感词替换 / 安静时段判定 / 撤回回显（无 IO）

import type { OneBotQuietHoursRange } from '../onebot.types';

// info 刷屏守卫选项
export interface SpamGuardOptions {
  // info 窗口内允许的消息条数
  maxMessages: number;
  // info 滑动窗口毫秒数
  windowMs: number;
  // info 时间源（测试可注入）
  now: () => number;
}

// info 刷屏检查结果
export interface SpamCheckResult {
  // info 是否拦截
  blocked: boolean;
  // info 拦截原因
  reason?: string;
}

// info 刷屏守卫
export interface SpamGuard {
  // info 检查某用户在某会话是否超限（未超限时记账）
  check(userId: string, chatId: string): SpamCheckResult;
}

// info 创建滑动窗口刷屏守卫
export function createSpamGuard(options: SpamGuardOptions): SpamGuard {
  const maxMessages = Math.max(1, Math.floor(options.maxMessages));
  const windowMs = Math.max(1, Math.floor(options.windowMs));
  const buckets = new Map<string, number[]>();
  return {
    check(userId: string, chatId: string): SpamCheckResult {
      const now = options.now();
      const key = `${chatId}|${userId}`;
      const recent = (buckets.get(key) ?? []).filter((ts) => ts > now - windowMs);
      if (recent.length >= maxMessages) {
        buckets.set(key, recent);
        return {
          blocked: true,
          reason: `${Math.ceil(windowMs / 1000)} 秒内消息超过 ${maxMessages} 条`,
        };
      }
      recent.push(now);
      buckets.set(key, recent);
      return { blocked: false };
    },
  };
}

// info 转义正则特殊字符
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// info 敏感词匹配替换：大小写不敏感，长词优先，命中替换为 ***
export function maskSensitiveWords(
  text: string,
  words: string[],
): { text: string; hit: boolean } {
  const normalized = words
    .map((word) => word.trim())
    .filter((word) => word !== '')
    .sort((left, right) => right.length - left.length);
  let result = text;
  let hit = false;
  for (const word of normalized) {
    const pattern = new RegExp(escapeRegExp(word), 'gi');
    if (!pattern.test(result)) {
      continue;
    }
    result = result.replace(new RegExp(escapeRegExp(word), 'gi'), '***');
    hit = true;
  }
  return { text: result, hit };
}

// info 解析 HH:mm 为当日分钟数，非法返回 null
function parseHourMinute(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) {
    return null;
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) {
    return null;
  }
  return hour * 60 + minute;
}

// info 判定某一时刻是否处于安静时段（支持跨天，起点包含终点不包含）
export function isQuietHours(now: number, range: OneBotQuietHoursRange): boolean {
  const start = parseHourMinute(range.start);
  const end = parseHourMinute(range.end);
  if (start === null || end === null || start === end) {
    return false;
  }
  const date = new Date(now);
  const minute = date.getHours() * 60 + date.getMinutes();
  // info 跨天区间以起点所在星期判定工作日（零点后归属前一天开始的区间）
  const crossesMidnight = start > end;
  const startDay =
    crossesMidnight && minute < end
      ? new Date(now - 24 * 60 * 60 * 1000).getDay()
      : date.getDay();
  const inRange = crossesMidnight
    ? minute >= start || minute < end
    : minute >= start && minute < end;
  if (!inRange) {
    return false;
  }
  if (range.weekdaysOnly && (startDay === 0 || startDay === 6)) {
    return false;
  }
  return true;
}

// info 构造撤回回显文案
export function formatRecallEcho(entry: { senderName: string; text: string }): string {
  return `[撤回] ${entry.senderName || '未知'}: ${entry.text}`;
}
