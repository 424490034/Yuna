/**
 * onebotOperationsCommands：运营玩法命令执行。
 *
 * 在适配器事件链中拦截签到、积分、运势、骰子、接龙命令，
 * 仅当玩法总开关与对应子项开启时处理，否则交回模型主链路。
 */

import type { InboundMessage } from '../../types';
import type { OneBotConfig } from '../onebot.types';
import { resolveFeatureAccess } from './onebotFeatureGateCore';
import {
  applyChainStep,
  applyCheckin,
  buildOperationsKey,
  formatOperationsDay,
  formatOperationsYesterday,
  parseOperationsCommand,
  readPoints,
  rollDice,
  rollFortune,
} from './onebotOperationsCore';
import {
  loadOperationsState,
  saveOperationsState,
} from './onebotOperationsStore';

/** 命令执行依赖 */
export interface OneBotOperationsCommandDeps {
  /** 当前账号 */
  accountId: string;
  /** 回复文本 */
  reply: (chatId: string, text: string) => Promise<void>;
  /** 当前时间 */
  now?: () => number;
  /** 随机源 */
  random?: () => number;
  /** 存储根目录，测试可注入 */
  rootDir?: string;
}

/** 提取消息文本 */
function extractText(message: InboundMessage): string {
  return message.parts
    .filter((part) => part.type === 'text')
    .map((part) => part.text)
    .join('\n')
    .trim();
}

/** 取词尾字符 */
function tailOf(word: string): string {
  const chars = Array.from(word.trim());
  return chars.length > 0 ? chars[chars.length - 1] : '';
}

/** 处理运营玩法命令，返回是否已消费 */
export async function maybeHandleOperationsCommand(
  message: InboundMessage,
  config: OneBotConfig,
  deps: OneBotOperationsCommandDeps,
): Promise<boolean> {
  const command = parseOperationsCommand(extractText(message));
  if (!command) {
    return false;
  }
  const access = resolveFeatureAccess(config, 'member', `operations.${command.item}`);
  if (!access.allowed) {
    return false;
  }
  const now = deps.now ?? (() => Date.now());
  const random = deps.random ?? Math.random;
  const state = await loadOperationsState(deps.accountId, deps.rootDir);
  const key = buildOperationsKey(message.externalChatId, message.externalUserId);
  switch (command.item) {
    case 'checkin': {
      const timestamp = now();
      const result = applyCheckin(state, {
        key,
        today: formatOperationsDay(timestamp),
        yesterday: formatOperationsYesterday(timestamp),
        random,
      });
      await saveOperationsState(deps.accountId, state, deps.rootDir);
      if (!result.ok) {
        await deps.reply(
          message.externalChatId,
          `今天已经签到过了，连续签到 ${result.streak} 天。`,
        );
        return true;
      }
      const total = readPoints(state, key);
      await deps.reply(
        message.externalChatId,
        `签到成功，获得 ${result.points} 积分，连续签到 ${result.streak} 天，当前积分 ${total}。`,
      );
      return true;
    }
    case 'points': {
      await deps.reply(
        message.externalChatId,
        `当前积分：${readPoints(state, key)}`,
      );
      return true;
    }
    case 'fortune': {
      const fortune = rollFortune(random);
      await deps.reply(
        message.externalChatId,
        `今日运势：${fortune.level}\n${fortune.detail}\n幸运数字：${fortune.luckyNumber}`,
      );
      return true;
    }
    case 'dice': {
      const faces = Number.parseInt(command.args, 10);
      const faceCount = Number.isFinite(faces) ? faces : 6;
      const value = rollDice(faceCount, random);
      await deps.reply(
        message.externalChatId,
        `掷出了 ${value} 点（${Math.max(2, Math.min(100, faceCount))} 面骰）。`,
      );
      return true;
    }
    case 'idiom': {
      const result = applyChainStep(state, {
        chatId: message.externalChatId,
        userId: message.externalUserId,
        word: command.args,
        now: now(),
      });
      await saveOperationsState(deps.accountId, state, deps.rootDir);
      if (!result.ok) {
        await deps.reply(
          message.externalChatId,
          `接龙失败，需要以「${result.expected}」开头。`,
        );
        return true;
      }
      if (!result.lastWord) {
        await deps.reply(
          message.externalChatId,
          '接龙尚未开始，发送 /接龙 <词语> 开始。',
        );
        return true;
      }
      if (result.started) {
        await deps.reply(
          message.externalChatId,
          `接龙开始：${result.lastWord}，请以「${tailOf(result.lastWord)}」开头接龙。`,
        );
        return true;
      }
      await deps.reply(
        message.externalChatId,
        `接龙成功：${result.lastWord}，下一位请以「${tailOf(result.lastWord)}」开头。`,
      );
      return true;
    }
    default:
      return false;
  }
}
