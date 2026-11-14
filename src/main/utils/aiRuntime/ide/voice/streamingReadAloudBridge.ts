/**
 * 流式朗读接线桥
 *
 * 口径：
 * - 助手回复轮次开始时读取流式朗读开关，关闭时不触碰播放链路；
 * - 仅当前轮次线程的增量文本进入流式朗读器，避免多线程串音；
 * - 轮次正常结束排空缓冲，中止或用户停止时清空队列不留残留；
 * - 播放与失败回退由流式朗读器统一承担。
 */

import { streamingVocalizer } from './streamingVocalizer';
import { resolveStreamReadAloudEnabled } from './voiceSettingsCore';

/** 当前流式朗读会话 */
interface StreamReadAloudSession {
  /** 会话所属线程 */
  threadId: string;
  /** 本轮是否开启流式朗读 */
  enabled: boolean;
}

/** 进程级当前会话（同一时刻只保留一路自动朗读） */
let activeSession: StreamReadAloudSession | null = null;

/**
 * 开始一轮流式朗读会话
 *
 * @param threadId 会话线程 id
 */
export function beginStreamingReadAloud(threadId: string): void {
  // info 其他线程仍在朗读时先清空，避免两路语音叠加
  if (activeSession && activeSession.threadId !== threadId) {
    cancelStreamingReadAloud();
  }
  const enabled = resolveStreamReadAloudEnabled();
  activeSession = { threadId, enabled };
  if (!enabled) {
    return;
  }
  streamingVocalizer.begin({ entry: 'readAloud' });
}

/**
 * 流入当前线程的助手回复增量文本
 *
 * @param threadId 会话线程 id
 * @param text 增量文本
 */
export function feedStreamingReadAloud(threadId: string, text: string): void {
  if (!activeSession || activeSession.threadId !== threadId || !activeSession.enabled) {
    return;
  }
  if (!text) {
    return;
  }
  streamingVocalizer.push(text);
}

/**
 * 结束当前轮次的流式朗读会话
 *
 * @param threadId 会话线程 id
 * @param aborted 轮次是否中止（中止直接清空，不续播剩余片段）
 */
export function finishStreamingReadAloud(threadId: string, aborted: boolean): void {
  const current = activeSession;
  if (!current || current.threadId !== threadId) {
    return;
  }
  activeSession = null;
  if (!current.enabled) {
    return;
  }
  if (aborted) {
    streamingVocalizer.clear();
    return;
  }
  void streamingVocalizer.flush();
}

/**
 * 取消当前流式朗读（用户停止或手动朗读抢占）
 *
 * 仅在有活动会话或仍有流式播放时清空，普通朗读链路不受影响。
 */
export function cancelStreamingReadAloud(): void {
  const hadSession = activeSession !== null;
  activeSession = null;
  if (hadSession || streamingVocalizer.isSpeaking()) {
    streamingVocalizer.clear();
  }
}
