/**
 * onebotOperationsCore：渠道3 运营玩法的纯逻辑。
 *
 * 负责命令解析、签到/积分/运势/骰子/接龙状态变更，不涉及文件与网络 IO。
 */

import type { OneBotOperationItem } from './onebotFeatureGateCore';

/** 签到记录 */
export interface OneBotCheckinRecord {
  /** 最近签到日期 YYYY-MM-DD */
  date: string;
  /** 连续签到天数 */
  streak: number;
}

/** 接龙记录 */
export interface OneBotChainRecord {
  /** 最近一次接龙的词 */
  lastWord: string;
  /** 接龙用户 */
  userId: string;
  /** 更新时间 */
  updatedAt: number;
}

/** 运营玩法持久化状态 */
export interface OneBotOperationsState {
  /** 积分，key 为 chatId:userId */
  points: Record<string, number>;
  /** 签到，key 为 chatId:userId */
  checkins: Record<string, OneBotCheckinRecord>;
  /** 接龙，key 为 chatId */
  chains: Record<string, OneBotChainRecord>;
}

/** 命令解析结果 */
export interface OneBotOperationsCommand {
  /** 玩法项 */
  item: OneBotOperationItem;
  /** 命令参数 */
  args: string;
}

/** 签到结果 */
export type OneBotCheckinResult =
  | { ok: false; reason: 'already'; streak: number }
  | { ok: true; points: number; streak: number };

/** 接龙结果 */
export type OneBotChainResult =
  | { ok: true; started: boolean; lastWord: string }
  | { ok: false; reason: 'mismatch'; expected: string };

/** 运势结果 */
export interface OneBotFortuneResult {
  /** 运势等级 */
  level: string;
  /** 运势说明 */
  detail: string;
  /** 幸运数字 */
  luckyNumber: number;
}

/** 命令别名表 */
const COMMAND_ALIASES: ReadonlyArray<{
  item: OneBotOperationItem;
  aliases: readonly string[];
}> = [
  { item: 'checkin', aliases: ['/签到', '/打卡'] },
  { item: 'points', aliases: ['/积分', '/我的积分'] },
  { item: 'fortune', aliases: ['/运势', '/今日运势'] },
  { item: 'dice', aliases: ['/骰子', '/roll'] },
  { item: 'idiom', aliases: ['/接龙'] },
];

/** 运势等级池 */
const FORTUNE_LEVELS: ReadonlyArray<OneBotFortuneResult> = [
  { level: '大吉', detail: '今天适合推进重要事项，把握机会。', luckyNumber: 8 },
  { level: '中吉', detail: '稳扎稳打，按计划行事会有不错收获。', luckyNumber: 6 },
  { level: '小吉', detail: '保持耐心，小事上会有意外惊喜。', luckyNumber: 3 },
  { level: '平', detail: '平常心对待，避免冲动决策。', luckyNumber: 5 },
  { level: '小凶', detail: '放慢节奏，先处理手头确定的事情。', luckyNumber: 2 },
];

/** 创建空状态 */
export function createEmptyOperationsState(): OneBotOperationsState {
  return { points: {}, checkins: {}, chains: {} };
}

/** 解析运营玩法命令 */
export function parseOperationsCommand(
  text: string,
): OneBotOperationsCommand | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith('/')) {
    return null;
  }
  for (const entry of COMMAND_ALIASES) {
    for (const alias of entry.aliases) {
      if (trimmed === alias || trimmed.startsWith(`${alias} `)) {
        return {
          item: entry.item,
          args: trimmed.slice(alias.length).trim(),
        };
      }
    }
  }
  return null;
}

/** 生成积分键 */
export function buildOperationsKey(chatId: string, userId: string): string {
  return `${chatId}:${userId}`;
}

/** 计算本地日期 YYYY-MM-DD */
export function formatOperationsDay(ts: number): string {
  const date = new Date(ts);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** 计算昨天日期 YYYY-MM-DD */
export function formatOperationsYesterday(ts: number): string {
  return formatOperationsDay(ts - 24 * 60 * 60 * 1000);
}

/** 执行签到，返回积分与连续天数 */
export function applyCheckin(
  state: OneBotOperationsState,
  params: {
    key: string;
    today: string;
    yesterday: string;
    random: () => number;
  },
): OneBotCheckinResult {
  const existing = state.checkins[params.key];
  if (existing?.date === params.today) {
    return { ok: false, reason: 'already', streak: existing.streak };
  }
  const streak =
    existing?.date === params.yesterday ? existing.streak + 1 : 1;
  const points =
    5 + Math.floor(params.random() * 6) + Math.min(streak, 7);
  state.checkins[params.key] = { date: params.today, streak };
  state.points[params.key] = (state.points[params.key] ?? 0) + points;
  return { ok: true, points, streak };
}

/** 读取积分 */
export function readPoints(
  state: OneBotOperationsState,
  key: string,
): number {
  return state.points[key] ?? 0;
}

/** 掷骰子，面数限制在 2 到 100 */
export function rollDice(faces: number, random: () => number): number {
  const safeFaces = Math.max(2, Math.min(100, Math.floor(faces) || 6));
  return 1 + Math.floor(random() * safeFaces);
}

/** 抽取运势 */
export function rollFortune(random: () => number): OneBotFortuneResult {
  const index = Math.min(
    FORTUNE_LEVELS.length - 1,
    Math.floor(random() * FORTUNE_LEVELS.length),
  );
  return FORTUNE_LEVELS[index];
}

/** 取词尾字符 */
function lastCharOf(word: string): string {
  const chars = Array.from(word.trim());
  return chars.length > 0 ? chars[chars.length - 1] : '';
}

/** 执行接龙一步 */
export function applyChainStep(
  state: OneBotOperationsState,
  params: {
    chatId: string;
    userId: string;
    word: string;
    now: number;
    ttlMs?: number;
  },
): OneBotChainResult {
  const word = params.word.trim();
  const existing = state.chains[params.chatId];
  const ttl = params.ttlMs ?? 10 * 60 * 1000;
  const expired = existing
    ? params.now - existing.updatedAt > ttl
    : true;
  if (!existing || expired) {
    if (!word) {
      return { ok: true, started: false, lastWord: '' };
    }
    state.chains[params.chatId] = {
      lastWord: word,
      userId: params.userId,
      updatedAt: params.now,
    };
    return { ok: true, started: true, lastWord: word };
  }
  if (!word) {
    return { ok: true, started: false, lastWord: existing.lastWord };
  }
  const expected = lastCharOf(existing.lastWord);
  if (!word.startsWith(expected)) {
    return { ok: false, reason: 'mismatch', expected };
  }
  state.chains[params.chatId] = {
    lastWord: word,
    userId: params.userId,
    updatedAt: params.now,
  };
  return { ok: true, started: false, lastWord: word };
}
