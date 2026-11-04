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
  addTodo,
  applyChainStep,
  applyCheckin,
  buildLeaderboard,
  buildOperationsKey,
  completeTodo,
  createPoll,
  formatOperationsDay,
  formatOperationsYesterday,
  parseOperationsCommand,
  parsePollArgs,
  parseTodoArgs,
  readPoints,
  removeTodo,
  rollDice,
  rollFortune,
  summarizePoll,
  votePoll,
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
  /** 是否管理员，广播命令需要 */
  isAdmin?: boolean;
  /** 广播发送器 */
  broadcast?: (text: string) => Promise<void>;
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
    case 'poll': {
      const optionIndex = Number.parseInt(command.args, 10);
      const current = state.polls[message.externalChatId];
      if (current && String(optionIndex) === command.args.trim()) {
        const voted = votePoll(state, {
          chatId: message.externalChatId,
          userId: message.externalUserId,
          optionIndex,
        });
        if (!voted.ok) {
          await deps.reply(
            message.externalChatId,
            voted.reason === 'no-poll'
              ? '当前没有进行中的投票。'
              : `无效选项，请选择 1 到 ${current.options.length}。`,
          );
          return true;
        }
        await saveOperationsState(deps.accountId, state, deps.rootDir);
        const lines = summarizePoll(voted.poll).map(
          (row) => `${row.index}. ${row.text}（${row.count} 票）`,
        );
        await deps.reply(
          message.externalChatId,
          `已投给「${voted.poll.options[voted.option - 1]}」。\n${lines.join('\n')}`,
        );
        return true;
      }
      const parsed = parsePollArgs(command.args);
      if (!parsed) {
        await deps.reply(
          message.externalChatId,
          '用法：/投票 主题 | 选项1 | 选项2，投票时发送 /投票 序号。',
        );
        return true;
      }
      const poll = createPoll(state, {
        chatId: message.externalChatId,
        title: parsed.title,
        options: parsed.options,
        userId: message.externalUserId,
        now: now(),
        id: `${message.externalChatId}:${now()}`,
      });
      await saveOperationsState(deps.accountId, state, deps.rootDir);
      const optionLines = poll.options.map(
        (option, index) => `${index + 1}. ${option}`,
      );
      await deps.reply(
        message.externalChatId,
        `投票已创建：${poll.title}\n${optionLines.join('\n')}\n发送 /投票 序号 参与。`,
      );
      return true;
    }
    case 'todo': {
      const action = parseTodoArgs(command.args);
      if (!action) {
        await deps.reply(
          message.externalChatId,
          '用法：/待办 添加 内容、/待办 完成 序号、/待办 删除 序号。',
        );
        return true;
      }
      if (action.action === 'add') {
        const item = addTodo(state, {
          chatId: message.externalChatId,
          text: action.text,
          userId: message.externalUserId,
          now: now(),
          id: `${message.externalChatId}:${now()}`,
        });
        await saveOperationsState(deps.accountId, state, deps.rootDir);
        await deps.reply(message.externalChatId, `已添加待办：${item.text}`);
        return true;
      }
      if (action.action === 'done') {
        const item = completeTodo(state, message.externalChatId, action.index);
        if (!item) {
          await deps.reply(message.externalChatId, '待办序号不存在。');
          return true;
        }
        await saveOperationsState(deps.accountId, state, deps.rootDir);
        await deps.reply(message.externalChatId, `已完成待办：${item.text}`);
        return true;
      }
      if (action.action === 'remove') {
        const item = removeTodo(state, message.externalChatId, action.index);
        if (!item) {
          await deps.reply(message.externalChatId, '待办序号不存在。');
          return true;
        }
        await saveOperationsState(deps.accountId, state, deps.rootDir);
        await deps.reply(message.externalChatId, `已删除待办：${item.text}`);
        return true;
      }
      const list = state.todos[message.externalChatId] ?? [];
      if (list.length === 0) {
        await deps.reply(message.externalChatId, '当前没有待办。');
        return true;
      }
      const lines = list.map(
        (item, index) => `${index + 1}. [${item.done ? '已完成' : '未完成'}] ${item.text}`,
      );
      await deps.reply(
        message.externalChatId,
        `待办列表：\n${lines.join('\n')}`,
      );
      return true;
    }
    case 'leaderboard': {
      const entries = buildLeaderboard(state, message.externalChatId, 10);
      if (entries.length === 0) {
        await deps.reply(message.externalChatId, '当前还没有活跃积分记录。');
        return true;
      }
      const lines = entries.map(
        (entry, index) => `${index + 1}. ${entry.userId}：${entry.points} 分`,
      );
      await deps.reply(
        message.externalChatId,
        `活跃榜：\n${lines.join('\n')}`,
      );
      return true;
    }
    case 'broadcast': {
      if (deps.isAdmin !== true) {
        await deps.reply(message.externalChatId, '仅管理员可以发送广播。');
        return true;
      }
      if (!deps.broadcast) {
        await deps.reply(message.externalChatId, '广播通道未就绪。');
        return true;
      }
      if (!command.args.trim()) {
        await deps.reply(message.externalChatId, '用法：/广播 内容。');
        return true;
      }
      await deps.broadcast(command.args.trim());
      await deps.reply(message.externalChatId, '广播已发送。');
      return true;
    }
    case 'dailyReport': {
      const today = formatOperationsDay(now());
      const checked = Object.values(state.checkins).filter(
        (record) => record.date === today,
      ).length;
      const entries = buildLeaderboard(state, message.externalChatId, 3);
      const top = entries.length
        ? entries
            .map((entry, index) => `${index + 1}. ${entry.userId}：${entry.points} 分`)
            .join('\n')
        : '暂无积分记录';
      await deps.reply(
        message.externalChatId,
        `今日日报\n签到人数：${checked}\n活跃前三：\n${top}`,
      );
      return true;
    }
    default:
      return false;
  }
}
