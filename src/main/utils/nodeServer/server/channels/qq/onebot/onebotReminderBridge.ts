/**
 * onebotReminderBridge：群提醒命令。
 *
 * 解析 HH:mm 或 YYYY-MM-DD HH:mm，复用调度器的时间计算，
 * 到点后通过渠道回复原会话。
 */

import type { InboundMessage } from '../../types';
import { nextOccurrence } from '../../../scheduler/schedulerCore';
import type { OneBotConfig } from '../onebot.types';
import { resolveFeatureAccess } from './onebotFeatureGateCore';

/** 提醒解析结果 */
export interface OneBotReminderParseResult {
  /** 触发时间戳 */
  dueAt: number;
  /** 提醒内容 */
  text: string;
}

/** 提醒执行依赖 */
export interface OneBotReminderDeps {
  /** 回复文本 */
  reply: (chatId: string, text: string) => Promise<void>;
  /** 当前时间 */
  now?: () => number;
  /** 定时器，测试可注入 */
  schedule?: (task: () => void, delayMs: number) => void;
}

/** 提取消息文本 */
function extractText(message: InboundMessage): string {
  return message.parts
    .filter((part) => part.type === 'text')
    .map((part) => part.text)
    .join('\n')
    .trim();
}

/** 解析提醒参数 */
export function parseReminderArgs(
  args: string,
  now: number,
): OneBotReminderParseResult | null {
  const trimmed = args.trim();
  const full = /^(\d{4}-\d{2}-\d{2})\s+([0-2]\d:[0-5]\d)\s+(.+)$/.exec(trimmed);
  if (full) {
    const dueAt = new Date(`${full[1]}T${full[2]}:00`).getTime();
    if (!Number.isFinite(dueAt) || dueAt <= now) {
      return null;
    }
    return { dueAt, text: full[3].trim() };
  }
  const daily = /^([0-2]\d:[0-5]\d)\s+(.+)$/.exec(trimmed);
  if (!daily) {
    return null;
  }
  const dueAt = nextOccurrence([daily[1]], now);
  if (dueAt === null) {
    return null;
  }
  return { dueAt, text: daily[2].trim() };
}

/** 处理提醒命令，返回是否已消费 */
export async function maybeHandleReminderCommand(
  message: InboundMessage,
  config: OneBotConfig,
  deps: OneBotReminderDeps,
): Promise<boolean> {
  const text = extractText(message);
  if (!text.startsWith('/提醒')) {
    return false;
  }
  const access = resolveFeatureAccess(config, 'member', 'operations.reminder');
  if (!access.allowed) {
    return false;
  }
  const now = deps.now ?? (() => Date.now());
  const parsed = parseReminderArgs(text.slice('/提醒'.length).trim(), now());
  if (!parsed) {
    await deps.reply(
      message.externalChatId,
      '用法：/提醒 HH:mm 内容 或 /提醒 YYYY-MM-DD HH:mm 内容。',
    );
    return true;
  }
  const delay = Math.max(0, parsed.dueAt - now());
  const schedule =
    deps.schedule ??
    ((task: () => void, delayMs: number) => {
      const timer = setTimeout(task, delayMs);
      timer.unref?.();
    });
  schedule(() => {
    void deps.reply(message.externalChatId, `提醒：${parsed.text}`);
  }, delay);
  await deps.reply(
    message.externalChatId,
    `已设置提醒：${new Date(parsed.dueAt).toLocaleString('zh-CN')} ${parsed.text}`,
  );
  return true;
}
