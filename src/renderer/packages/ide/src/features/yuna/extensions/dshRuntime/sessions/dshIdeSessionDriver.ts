/** 将 IDE 线程与消息投影为身份稳定的 DSH session 驱动。 */
import type { ChatMessage, ThreadInfo } from '../../../../../../../agent-chat/src/types/threadTypes';
import { createSnapshotStore } from '../../../../../../../agent-chat/src/extensions/dshRuntime/dshClientStoreBridge';
import { createDshIdeSubmissionBridge } from './dshIdeSubmissionBridge';
import { DshIdeSessionActions } from './dshIdeSessionActions';
import { createDefaultDshSessionSnapshot } from '../../../../../../../agent-chat/src/extensions/dshRuntime/sessions/dshSessionFace';
import {
  createDshIdeSessionEventSource, DshIdeSessionEventSource, type DshIdeSessionEventHost,
} from './dshIdeSessionEventSource';
import type { DshIdeSubmissionObservationHost } from './dshIdeSubmissionWatcher';
import type {
  DshSessionDriver, DshSessionEventSource, DshSessionPromptDriverRequest,
  DshSessionGenerationOwner, DshSessionSnapshot, DshSubmissionWatchTarget, DshRemoteResult,
} from '../../../../../../../agent-chat/src/extensions/dshRuntime/sessions/dshSessionScopeTypes';

/** IDE 同步快照、提交观察与事件窗口通道的完整宿主。 */
export type DshIdeSessionDriverHost = DshIdeSubmissionObservationHost & DshIdeSessionEventHost;

/** IDE 当前可证明的线程快照；未传入消息时表示该线程尚未载入历史。 */
export interface DshIdeSessionDriverUpdate {
  readonly thread: ThreadInfo | undefined;
  readonly messages?: readonly ChatMessage[];
}

/** 从线程与当前已载入消息生成官方快照，缺失数据保持为空而不假定成功。 */
function projectSnapshot(sessionId: string, update: DshIdeSessionDriverUpdate): DshSessionSnapshot {
  const { thread, messages } = update;
  if (!thread) return { ...createDefaultDshSessionSnapshot(sessionId), removed: true };
  const hasUserMessages = thread.hasUserMessages === true || messages?.some(message => message.role === 'user') === true;
  const lastMessage = messages?.[messages.length - 1];
  const lastAgentError = thread.turnStatus === 'error' && lastMessage?.role === 'assistant'
    ? lastMessage.content.trim() || lastMessage.error?.detail || null
    : null;
  return {
    ...createDefaultDshSessionSnapshot(sessionId),
    running: thread.isAwaitingReply === true,
    openState: messages === undefined ? 'cold' : 'open',
    blank: !hasUserMessages,
    lastAgentError,
    promptAttempted: hasUserMessages,
    awaitingFirstTurn: thread.isAwaitingReply === true && !hasUserMessages,
  };
}

/** 身份稳定的 IDE 会话驱动；目录和消息变化只更新内部快照。 */
export class DshIdeSessionDriver implements DshSessionDriver {
  readonly sessionId: string;
  readonly snapshot: DshSessionDriver['snapshot'];
  readonly eventSource: DshIdeSessionEventSource;
  private readonly store;
  private readonly submissions: ReturnType<typeof createDshIdeSubmissionBridge>;
  private readonly actions: DshIdeSessionActions;
  private readonly eventSources = new WeakMap<DshSessionGenerationOwner, DshIdeSessionEventSource>();

  constructor(sessionId: string, private readonly host: DshIdeSessionDriverHost) {
    this.sessionId = sessionId;
    this.store = createSnapshotStore(createDefaultDshSessionSnapshot(sessionId));
    this.snapshot = { getSnapshot: this.store.getSnapshot, subscribe: this.store.subscribe };
    this.eventSource = createDshIdeSessionEventSource(sessionId, host);
    this.submissions = createDshIdeSubmissionBridge({ sessionId, host });
    this.actions = new DshIdeSessionActions(sessionId, host);
  }

  /** 为一次 retained generation 创建独立事件窗口，避免旧 scope 继续接收新代际通知。 */
  createEventSource(owner?: DshSessionGenerationOwner): DshSessionEventSource {
    const source = createDshIdeSessionEventSource(this.sessionId, this.host);
    if (owner !== undefined) this.eventSources.set(owner, source);
    return source;
  }

  /** 更新目录事实和当前已载入消息，驱动对象本身始终保持同一身份。 */
  update(update: { readonly sessionId: string; readonly thread: ThreadInfo | undefined;
    readonly messages?: readonly ChatMessage[] }): void {
    if (update.sessionId !== this.sessionId) return;
    this.store.set(projectSnapshot(this.sessionId, { thread: update.thread, messages: update.messages }));
  }

  prompt(request: DshSessionPromptDriverRequest): Promise<DshRemoteResult<{ accepted: true }>> {
    return this.submissions.driver.prompt?.(request) ?? Promise.resolve({ ok: false,
      error: { code: 'ide-session-unsupported', message: `IDE session "${this.sessionId}" does not implement session.prompt` } });
  }

  watchSubmission(target: DshSubmissionWatchTarget): () => void {
    return this.submissions.driver.watchSubmission?.(target) ?? (() => undefined);
  }

  /** 使用当前代际绑定的事件窗口执行读回，旧代际请求在 await 后失效。 */
  readAttachment(
    attachment: unknown,
    owner: DshSessionGenerationOwner,
  ): Promise<DshRemoteResult<{ attachment: unknown; data: Uint8Array }>> {
    return this.actions.readAttachment(attachment, owner);
  }

  /** 将公开队列动作交给严格校验后的 IDE 队列通道。 */
  updateQueue(
    itemId: string,
    action: unknown,
    owner: DshSessionGenerationOwner,
  ): Promise<DshRemoteResult<{ accepted: true }>> {
    return this.actions.updateQueue(itemId, action, owner);
  }

  /** 取消复用 IDE 的全量中止链路。 */
  cancel(owner: DshSessionGenerationOwner): Promise<DshRemoteResult<{ accepted: true }>> {
    return this.actions.cancel(owner);
  }

  /** 标题和持久事件序号均来自 IDE 重命名结果。 */
  rename(
    title: string,
    owner: DshSessionGenerationOwner,
  ): Promise<DshRemoteResult<{ title: string; seq: number }>> {
    return this.actions.rename(title, owner);
  }

  /** 经完整命令行入口执行 DSH 与 IDE 已有命令，并在 await 后检查代际。 */
  command(
    line: unknown,
    owner: DshSessionGenerationOwner,
  ): Promise<DshRemoteResult<{ matched: boolean }>> {
    return this.actions.command(line, owner);
  }

  /** 在构造该代际 face 时创建的同一事件窗口上暂存较早历史。 */
  async loadOlder(
    options: { deferConsumption?: boolean } | undefined,
    owner: DshSessionGenerationOwner,
  ): Promise<void> {
    if (!this.isLiveOwner(owner)) return;
    const source = this.eventSources.get(owner) ?? this.eventSource;
    await source.loadOlder(options);
  }

  /** 原子消费已暂存的旧页；过期代际不得改动新窗口。 */
  consumeOlder(owner: DshSessionGenerationOwner): boolean {
    if (!this.isLiveOwner(owner)) return false;
    const source = this.eventSources.get(owner) ?? this.eventSource;
    return source.consumeOlder();
  }

  /** 按权威持久序号连续补齐历史，await 期间更换代际会停止消费。 */
  async loadThrough(seq: number, owner: DshSessionGenerationOwner): Promise<void> {
    if (!Number.isSafeInteger(seq) || seq < 0 || Object.is(seq, -0)) {
      throw new Error('invalid DSH session event sequence');
    }
    if (!this.isLiveOwner(owner)) return;
    const source = this.eventSources.get(owner) ?? this.eventSource;
    await source.loadThrough(seq);
  }

  private isLiveOwner(owner: DshSessionGenerationOwner): boolean {
    return owner.sessionId === this.sessionId && owner.isLive();
  }
}
