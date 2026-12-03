/**
 * petThreadConstants — 桌宠内部对话线程标识共享常量。
 */

/** 桌宠专属对话线程前缀（内部 LLM 轮次不弹系统通知） */
export const PET_CHAT_THREAD_PREFIX = 'pet-desktop-';

/** 桌宠专属对话工作区入口标识（固定目录 <home>/yuna-ai/pet） */
export const PET_CHAT_WORKSPACE_FEATURE = 'pet';

/** 是否桌宠内部对话线程 */
export const isPetChatThreadId = (threadId: string): boolean =>
  threadId.startsWith(PET_CHAT_THREAD_PREFIX);
