/** IDE 线程的 DSH 会话日志权威适配。 */
import type {
  DshAssistantLiveChunkEvent, DshSessionEvent,
} from '../../../../../../../shared/ide/dshSessionEventTypes';
import type { DshSessionEventDraft } from '../../../../../../../shared/ide/dshSessionEventLog';

/** 由宿主快照实现的同步持久与窗口广播边界。 */
export interface DshSessionEventHost {
  /** 读取线程当前连续日志；损坏日志必须抛错。 */
  readonly read: (threadId: string) => readonly DshSessionEvent[];
  /** 校验并持久化一条普通事件，随后发布普通持久事件通知。 */
  readonly append: (threadId: string, draft: DshSessionEventDraft) => DshSessionEvent;
  /** 校验并持久化助手终态，再以单条原子通知结算对应实时尝试。 */
  readonly appendAssistantSettlement?: (
    threadId: string,
    attemptId: string,
    draft: DshSessionEventDraft,
  ) => DshSessionEvent;
  /** 校验后发布一条实时模型流片段。 */
  readonly publishLiveChunk?: (threadId: string, event: DshAssistantLiveChunkEvent) => void;
}

/** 跨 Cordis 分块共享的宿主接线。 */
interface DshSessionEventAuthorityGlobal {
  host?: DshSessionEventHost;
}

/** 读取进程级权威容器。 */
function authorityGlobal(): DshSessionEventAuthorityGlobal {
  const key = Symbol.for('yuna.dsh.session.event.authority');
  const root = globalThis as unknown as Record<symbol, DshSessionEventAuthorityGlobal | undefined>;
  root[key] ??= {};
  return root[key];
}

/** 递归冻结宿主提交的纯 JSON 事件。 */
function freezeEvent(event: DshSessionEvent): DshSessionEvent {
  const visit = (value: unknown): void => {
    if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return;
    for (const child of Object.values(value as Record<string, unknown>)) visit(child);
    Object.freeze(value);
  };
  visit(event);
  return event;
}

/** 绑定 IDE 快照适配器；传入 null 用于卸载。 */
export function configureDshSessionEventHost(host: DshSessionEventHost | null): void {
  const container = authorityGlobal();
  if (host) container.host = host;
  else delete container.host;
}

/** 读取日志；未绑定宿主时拒绝制造进程内伪持久日志。 */
export function readDshHostSessionEvents(threadId: string): readonly DshSessionEvent[] {
  const host = authorityGlobal().host;
  if (!host) throw new Error('dsh-session-event-authority-unavailable');
  return host.read(threadId);
}

/** 通过唯一宿主边界提交并冻结普通事件。 */
export function appendDshHostSessionEvent(
  threadId: string,
  draft: DshSessionEventDraft,
): DshSessionEvent {
  const host = authorityGlobal().host;
  if (!host) throw new Error('dsh-session-event-authority-unavailable');
  return freezeEvent(host.append(threadId, draft));
}

/** 由创建模型尝试的调用方显式提交并原子结算助手终态。 */
export function appendDshHostAssistantSettlement(
  threadId: string,
  attemptId: string,
  draft: DshSessionEventDraft,
): DshSessionEvent {
  const append = authorityGlobal().host?.appendAssistantSettlement;
  if (!append) throw new Error('dsh-session-assistant-settlement-authority-unavailable');
  return freezeEvent(append(threadId, attemptId, draft));
}

/** 发布瞬时的助手片段；没有窗口宿主时明确拒绝，避免产生只存在于内存的伪事件。 */
export function publishDshHostAssistantLiveChunk(
  threadId: string,
  event: DshAssistantLiveChunkEvent,
): void {
  const publisher = authorityGlobal().host?.publishLiveChunk;
  if (!publisher) throw new Error('dsh-session-live-chunk-authority-unavailable');
  publisher(threadId, event);
}
