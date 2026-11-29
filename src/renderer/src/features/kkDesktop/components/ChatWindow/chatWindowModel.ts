/**
 * chatWindowModel — 对话窗纯逻辑（轮次成对分组 + 记忆窗口画线计算）。
 *
 * 与 React 解耦便于单测：记忆轮次与主进程同口径（user 轮为轮边界，最近 N 轮携带）。
 */
import type { PetChatMessage } from '../WhalePet/hooks/petChatModel';

/** 一轮对话（user + assistant 共享同一 ts；缺半轮时允许单侧缺失） */
export interface ChatRound {
  /** 轮次时间戳（成对删除依据） */
  ts: number;
  /** 用户消息 */
  user?: PetChatMessage;
  /** 桌宠消息 */
  assistant?: PetChatMessage;
}

/** 记忆窗口切分结果 */
export interface HistoryWindowSplit {
  /** 会带上（最近 N 轮，进入提示词历史摘要） */
  carried: PetChatMessage[];
  /** 不带上（超出记忆窗口的更早轮次） */
  dropped: PetChatMessage[];
}

/** 按 ts 成对分组（保持追加顺序；同一 ts 的 user/assistant 合并为一轮） */
export const groupRounds = (history: readonly PetChatMessage[]): ChatRound[] => {
  /** ts → 轮次 */
  const rounds = new Map<number, ChatRound>();
  /** 首次出现顺序 */
  const order: number[] = [];
  for (const message of history) {
    /** 既有轮次 */
    const existing = rounds.get(message.ts);
    if (!existing) {
      rounds.set(message.ts, { ts: message.ts, [message.role]: message });
      order.push(message.ts);
      continue;
    }
    existing[message.role] = message;
  }
  return order
    .map((ts) => rounds.get(ts))
    .filter((round): round is ChatRound => round !== undefined);
};

/**
 * 按记忆轮数切分历史：最近 N 轮为「会带上」，更早的为「不带上」。
 *
 * 轮边界与主进程裁剪同口径（user 消息为每轮起点）；N<=0 时全部不带上。
 */
export const splitHistoryByWindow = (
  history: readonly PetChatMessage[],
  rounds: number,
): HistoryWindowSplit => {
  if (rounds <= 0 || history.length === 0) {
    return { carried: [], dropped: [...history] };
  }
  /** 每轮起点（user 下标） */
  const userIndices = history
    .map((message, index) => (message.role === 'user' ? index : -1))
    .filter((index) => index >= 0);
  // info 没有用户消息的历史无法按轮切分，整段视为不带上
  if (userIndices.length === 0) {
    return { carried: [], dropped: [...history] };
  }
  if (rounds >= userIndices.length) {
    return { carried: [...history], dropped: [] };
  }
  /** 记忆窗口起点 */
  const start = userIndices[userIndices.length - rounds];
  return { carried: history.slice(start), dropped: history.slice(0, start) };
};
