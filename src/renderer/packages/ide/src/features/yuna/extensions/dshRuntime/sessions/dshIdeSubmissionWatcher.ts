/** IDE 提交收据观察：以真实队列和持久消息证明提交是否被接收。 */
import type {
  DshFileAttachmentRef, DshImageAttachmentRef, DshPendingSubmissionPlacement,
  DshSessionGenerationOwner, DshSubmissionObserver, DshSubmissionWatchTarget,
} from '../../../../../../../agent-chat/src/extensions/dshRuntime/sessions/dshSessionScopeTypes';

/** 提交收据观察所需的 IDE 通道。 */
export interface DshIdeSubmissionObservationHost {
  invoke(channel: string, ...args: unknown[]): Promise<unknown>;
  subscribeChat?(callback: (payload: unknown) => void): () => void;
}

type DshSubmissionAttachment = DshImageAttachmentRef | DshFileAttachmentRef;

interface DshSubmissionWatchEntry {
  readonly observer: DshSubmissionObserver;
  readonly owner: DshSessionGenerationOwner;
  disposed: boolean;
  acceptedDelivered: boolean;
  observedDelivered: boolean;
}

interface DshSubmissionWatchRecord {
  readonly requestId: string;
  readonly placement: DshPendingSubmissionPlacement;
  readonly entries: Set<DshSubmissionWatchEntry>;
  accepted: boolean;
  observed: readonly DshSubmissionAttachment[] | undefined;
  probing: boolean;
  probeAgain: boolean;
}

/** 同一请求身份在不同展示位置必须拥有独立观察生命周期。 */
function recordKey(requestId: string, placement: DshPendingSubmissionPlacement): string {
  return `${requestId}\u0000${placement}`;
}

/** 从持久消息片段提取可供插件展示的附件身份。 */
export function readDshSubmissionAttachments(parts: unknown): DshSubmissionAttachment[] {
  if (!Array.isArray(parts)) return [];
  const attachments: DshSubmissionAttachment[] = [];
  for (const part of parts) {
    if (!part || typeof part !== 'object') continue;
    const value = part as Record<string, unknown>;
    if (value.kind === 'image_ref') {
      const mime = value.mimeType;
      if ((mime !== 'image/png' && mime !== 'image/jpeg' && mime !== 'image/webp' && mime !== 'image/gif')
        || typeof value.attachmentId !== 'string'
        || typeof value.sizeBytes !== 'number' || !Number.isFinite(value.sizeBytes) || value.sizeBytes <= 0
        || typeof value.width !== 'number' || !Number.isFinite(value.width) || value.width <= 0
        || typeof value.height !== 'number' || !Number.isFinite(value.height) || value.height <= 0) continue;
      attachments.push({ attachmentId: value.attachmentId,
        mediaType: mime as DshImageAttachmentRef['mediaType'], bytes: value.sizeBytes,
        width: value.width, height: value.height });
    } else if (value.kind === 'file_ref') {
      if (typeof value.attachmentId !== 'string' || typeof value.label !== 'string'
        || typeof value.sizeBytes !== 'number' || !Number.isFinite(value.sizeBytes) || value.sizeBytes < 0) continue;
      attachments.push({ attachmentId: value.attachmentId, name: value.label, bytes: value.sizeBytes });
    }
  }
  return attachments;
}

/** 将通知回调异常隔离在观察状态机之外。 */
function reportObserverFailure(requestId: string, operation: string, error: unknown): void {
  console.error(`[dsh-session] submission observer ${operation} "${requestId}" failed`, error);
}

/** 一侧观察器负责把 DSH 请求身份与 IDE 真实队列、消息关联。 */
export class DshIdeSubmissionWatcher {
  private readonly records = new Map<string, DshSubmissionWatchRecord>();
  private readonly unsubscribeChat?: () => void;
  private disposed = false;

  constructor(
    private readonly sessionId: string,
    private readonly host: DshIdeSubmissionObservationHost,
  ) {
    this.unsubscribeChat = host.subscribeChat?.(payload => {
      if (!this.disposed) this.onChatPayload(payload);
    });
  }

  /** 登记观察者；已证明的状态立即交付，返回值严格幂等。 */
  watch(target: DshSubmissionWatchTarget): () => void {
    const record = this.recordOf(target.requestId, target.placement);
    const entry: DshSubmissionWatchEntry = { observer: target.observer, owner: target.owner,
      disposed: false, acceptedDelivered: false, observedDelivered: false };
    record.entries.add(entry);
    this.deliverAccepted(record.requestId, record, entry);
    this.deliverObserved(record.requestId, record, entry);
    const key = recordKey(target.requestId, target.placement);
    if (!record.observed && !record.accepted) void this.probe(key);
    return (): void => {
      if (entry.disposed) return;
      entry.disposed = true;
      record.entries.delete(entry);
      if (record.entries.size === 0) this.records.delete(key);
    };
  }

  /** prompt RPC 明确接受后发布收据；它不会代替持久观察。 */
  accepted(requestId: string, placement: DshPendingSubmissionPlacement): void {
    const record = this.records.get(recordKey(requestId, placement));
    if (!record) return;
    record.accepted = true;
    for (const entry of record.entries) this.deliverAccepted(requestId, record, entry);
  }

  /** 宿主交付真实线程消息后，以持久用户消息退休回显。 */
  observeMessages(messages: unknown): void {
    const list = Array.isArray(messages) ? messages : [];
    for (const record of this.records.values()) {
      if (record.observed) continue;
      const message = list.find(value => this.isRequestMessage(value, record.requestId));
      if (message) this.settleObserved(record.requestId, record, message);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.unsubscribeChat?.();
    for (const record of this.records.values()) {
      for (const entry of record.entries) entry.disposed = true;
    }
    this.records.clear();
  }

  private recordOf(requestId: string, placement: DshPendingSubmissionPlacement): DshSubmissionWatchRecord {
    const key = recordKey(requestId, placement);
    const existing = this.records.get(key);
    if (existing) return existing;
    const record: DshSubmissionWatchRecord = { requestId, placement, entries: new Set(), accepted: false,
      observed: undefined, probing: false, probeAgain: false };
    this.records.set(key, record);
    return record;
  }

  private deliverAccepted(requestId: string, record: DshSubmissionWatchRecord, entry: DshSubmissionWatchEntry): void {
    if (!record.accepted || entry.disposed || entry.acceptedDelivered || !entry.owner.isLive()) return;
    entry.acceptedDelivered = true;
    try { entry.observer.accepted(); }
    catch (error) { reportObserverFailure(requestId, 'accept', error); }
  }

  private deliverObserved(requestId: string, record: DshSubmissionWatchRecord, entry: DshSubmissionWatchEntry): void {
    if (record.observed === undefined || entry.disposed || entry.observedDelivered || !entry.owner.isLive()) return;
    entry.observedDelivered = true;
    try { entry.observer.observed(record.observed); }
    catch (error) { reportObserverFailure(requestId, 'observe', error); }
  }

  private settleAccepted(requestId: string, record: DshSubmissionWatchRecord, attachments?: DshSubmissionAttachment[]): void {
    record.accepted = true;
    if (!record.observed && attachments !== undefined) record.observed = [...attachments];
    for (const entry of record.entries) {
      this.deliverAccepted(requestId, record, entry);
      this.deliverObserved(requestId, record, entry);
    }
  }

  private settleObserved(requestId: string, record: DshSubmissionWatchRecord, message: unknown): void {
    if (record.observed !== undefined) return;
    const value = message as Record<string, unknown>;
    const attachments = readDshSubmissionAttachments(value.parts);
    this.settleAccepted(requestId, record, attachments);
  }

  private observeQueueItem(requestId: string, record: DshSubmissionWatchRecord, item: Record<string, unknown>): void {
    if (record.placement === 'queued') {
      this.settleAccepted(requestId, record, readDshSubmissionAttachments(item.parts));
      return;
    }
    this.settleAccepted(requestId, record);
  }

  private isRequestMessage(value: unknown, requestId: string): boolean {
    if (!value || typeof value !== 'object') return false;
    const message = value as Record<string, unknown>;
    return message.role === 'user' && message.dshRequestId === requestId;
  }

  private onChatPayload(raw: unknown): void {
    if (!raw || typeof raw !== 'object') return;
    const payload = raw as Record<string, unknown>;
    if (payload.threadId !== this.sessionId) return;
    if (payload.type === 'queue_update' && Array.isArray(payload.queue)) {
      for (const rawItem of payload.queue) this.observeQueuePayload(rawItem);
    }
    if (payload.type === 'queue_update' || payload.type === 'queue_dispatched'
      || payload.type === 'done' || payload.type === 'error') {
      for (const [key, record] of this.records) {
        if (record.observed === undefined) void this.probe(key);
      }
    }
  }

  private observeQueuePayload(rawItem: unknown): void {
    if (!rawItem || typeof rawItem !== 'object') return;
    const item = rawItem as Record<string, unknown>;
    if (typeof item.dshRequestId !== 'string') return;
    for (const record of this.records.values()) {
      if (record.requestId === item.dshRequestId) this.observeQueueItem(record.requestId, record, item);
    }
  }

  /** 查询队列与持久消息；队列消失本身不能证明持久接收。 */
  private async probe(key: string): Promise<void> {
    const record = this.records.get(key);
    if (!record || record.observed !== undefined) return;
    if (record.probing) {
      record.probeAgain = true;
      return;
    }
    record.probing = true;
    try {
      const queueResult = await this.host.invoke('queue:list', this.sessionId);
      if (!this.isRecordLive(key, record)) return;
      if (queueResult && typeof queueResult === 'object') {
        const queue = (queueResult as Record<string, unknown>).queue;
        if (Array.isArray(queue)) {
          for (const rawItem of queue) {
            if (!rawItem || typeof rawItem !== 'object') continue;
            const item = rawItem as Record<string, unknown>;
            if (item.dshRequestId === record.requestId) this.observeQueueItem(record.requestId, record, item);
          }
        }
      }
      if (record.observed !== undefined) return;
      const messageResult = await this.host.invoke('threads:messages', this.sessionId);
      if (!this.isRecordLive(key, record)) return;
      const messages = messageResult && typeof messageResult === 'object'
        ? (messageResult as Record<string, unknown>).messages ?? messageResult : [];
      this.observeMessages(messages);
    } catch (error) {
      console.error(`[dsh-session] submission probe failed for "${record.requestId}"`, error);
    } finally {
      record.probing = false;
      if (record.probeAgain && this.isRecordLive(key, record)) {
        record.probeAgain = false;
        void this.probe(key);
      }
    }
  }

  private isRecordLive(key: string, record: DshSubmissionWatchRecord): boolean {
    return !this.disposed && this.records.get(key) === record && record.observed === undefined;
  }
}
