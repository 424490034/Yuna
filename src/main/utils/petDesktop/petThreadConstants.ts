/**
 * petThreadConstants — 桌宠内部对话线程标识共享常量。
 */

/** 桌宠专属对话线程前缀（内部 LLM 轮次不弹系统通知） */
export const PET_CHAT_THREAD_PREFIX = 'pet-desktop-';

/** 是否桌宠内部对话线程 */
export const isPetChatThreadId = (threadId: string): boolean =>
  threadId.startsWith(PET_CHAT_THREAD_PREFIX);
