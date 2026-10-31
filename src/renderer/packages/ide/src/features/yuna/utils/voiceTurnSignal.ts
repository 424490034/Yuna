/**
 * 语音轮次信号：连接输入区的「语音发起」与消息面板的「自动朗读」。
 *
 * - 语音转写完成后由输入区标记本轮来源，助手回复结束时消息面板消费标记并朗读；
 * - 新的语音录音开始时通知消息面板停止当前朗读。
 */

/** 标记有效期（毫秒）：超时视为发送失败或轮次已失效 */
const PENDING_TTL_MS = 5 * 60 * 1000;

/** 待消费的语音轮次标记时间戳（null 表示无标记） */
let pendingSince: number | null = null;

/** 标记变化订阅者 */
const pendingListeners = new Set<() => void>();

/** 停止朗读请求订阅者 */
const stopListeners = new Set<() => void>();

/** 通知待消费标记变化 */
function emitPending(): void {
  for (const listener of pendingListeners) {
    listener();
  }
}

/** 订阅待消费标记变化 */
export function subscribeVoiceTurnPending(listener: () => void): () => void {
  pendingListeners.add(listener);
  return () => {
    pendingListeners.delete(listener);
  };
}

/** 读取是否存在待消费的语音轮次标记（过期按无标记处理） */
export function isVoiceTurnPending(): boolean {
  if (pendingSince === null) {
    return false;
  }
  if (Date.now() - pendingSince > PENDING_TTL_MS) {
    pendingSince = null;
    return false;
  }
  return true;
}

/** 标记本轮由语音发起 */
export function markVoiceTurnPending(): void {
  pendingSince = Date.now();
  emitPending();
}

/** 消费语音轮次标记：返回 true 表示本轮需要自动朗读 */
export function consumeVoiceTurnPending(): boolean {
  const pending = isVoiceTurnPending();
  if (pendingSince !== null) {
    pendingSince = null;
    emitPending();
  }
  return pending;
}

/** 订阅「请求停止朗读」事件（新语音开始时由输入区触发） */
export function onVoicePlaybackStopRequested(listener: () => void): () => void {
  stopListeners.add(listener);
  return () => {
    stopListeners.delete(listener);
  };
}

/** 请求停止当前朗读 */
export function requestVoicePlaybackStop(): void {
  for (const listener of stopListeners) {
    listener();
  }
}

/** 重置模块级状态（仅测试使用） */
export function resetVoiceTurnSignalForTests(): void {
  pendingSince = null;
  pendingListeners.clear();
  stopListeners.clear();
}
