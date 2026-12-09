/**
 * chatPanelRounds — 对话轮次纯函数（记忆消息按轮分组 / 记忆分界线下标）。
 */
import type { PetChatMessage } from '../../WhalePet/hooks/petChatModel';
import type { ChatPanelRound } from '../types';

/** 记忆消息 → 按 ts 分轮（保持首次出现顺序） */
export const groupMessagesByRound = (messages: PetChatMessage[]): ChatPanelRound[] => {
  /** ts → 轮 */
  const map = new Map<number, ChatPanelRound>();
  /** 顺序（首次出现 ts） */
  const order: number[] = [];
  for (const message of messages) {
    /** 既有轮或新建 */
    let round = map.get(message.ts);
    if (!round) {
      round = { ts: message.ts };
      map.set(message.ts, round);
      order.push(message.ts);
    }
    if (message.role === 'user') {
      round.user = message;
    } else {
      round.assistant = message;
    }
  }
  return order.map((ts) => map.get(ts) as ChatPanelRound);
};

/** 记忆分界线在可见窗口内的下标（前 N 轮是上下文之外的展示；null=不画） */
export const computeMemoryLineIndex = (
  visibleLength: number,
  memoryRounds?: number,
): number | null => {
  if (memoryRounds === undefined || memoryRounds <= 0) {
    return null;
  }
  if (visibleLength <= memoryRounds) {
    return null;
  }
  return visibleLength - memoryRounds;
};
