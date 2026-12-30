/** 构造 retained session 对插件公开的可观察快照与真实动作面。 */
import { createSnapshotStore, type ObservableSnapshot } from '../dshClientStoreBridge';
import { foldDshActionCards } from '../dshActionCardProjection';
import type { DshSessionEvent } from '../../../vendor/shared/ide/dshSessionEventTypes';
import type {
  DshBeginSubmissionInput, DshFileAttachmentRef, DshImageAttachmentRef, DshPendingSubmission,
  DshPendingSubmissionRetirement, DshPendingSubmissionAttachment, DshProjectionsFace, DshRemoteFailureValue, DshRemoteResult, DshSessionDriver, DshSessionEventSource,
  DshSessionEventWindow, DshSessionFace, DshSessionGenerationOwner, DshSessionSnapshot, DshSubmissionHandle, DshSubmissionObserver,
} from './dshSessionScopeTypes';

/** 空事件窗口保持稳定对象身份，避免每次读取都制造新快照。 */
const EMPTY_EVENT_WINDOW: DshSessionEventWindow = {
  entries: [], hasMore: false, revision: 0, change: { kind: 'replace', entries: [] },
};
/** 所有无事件宿主共享稳定只读空源。 */
const EMPTY_EVENT_SOURCE: DshSessionEventSource = {
  getSnapshot: (): DshSessionEventWindow => EMPTY_EVENT_WINDOW,
  subscribe: (): (() => void) => () => undefined,
};

/** 宿主尚未接入某项动作时返回明确的能力错误。 */
function unsupported<T>(sessionId: string, operation: string): Promise<DshRemoteResult<T>> {
  return Promise.resolve({
    ok: false,
    error: { code: 'ide-session-unsupported', message: `IDE session "${sessionId}" does not implement ${operation}` },
  });
}

/** 创建空事件窗口源；它是真实空窗口，不伪造任何会话事件。 */
export function createEmptyDshSessionEventSource(): DshSessionEventSource {
  return EMPTY_EVENT_SOURCE;
}

/** 一次本地提交从注册、接受、持续展示到单次退休的完整记录。 */
interface DshSubmissionRecord {
  readonly echo: DshPendingSubmission;
  readonly onAccept?: () => void;
  readonly onRetire?: (retirement: DshPendingSubmissionRetirement) => void;
  accepted: boolean;
  acceptedNotified: boolean;
  retiring: boolean;
  done: boolean;
  scheduledRetirement?: DshPendingSubmissionRetirement;
  unsubscribe?: () => void;
}

/** 宿主代际释放时会同时解除底层快照订阅。 */
export interface DshCreatedSessionFace extends DshSessionFace { dispose(): void }

function durableEvents(source: DshSessionEventSource): readonly DshSessionEvent[] {
  return source.getSnapshot().entries.flatMap(entry => entry.type === 'event' ? [entry.event] : []);
}

/** 把由事件日志驱动的官方 projection key 暴露为稳定快照源。 */
export function createDshEventProjectionFace(
  sessionId: string,
  source: DshSessionEventSource,
): DshProjectionsFace {
  /** 每个 projection key 只保留一个对外快照源，遵守官方稳定身份契约。 */
  interface ProjectionRecord {
    readonly face: ObservableSnapshot<unknown>;
    readonly store: ReturnType<typeof createSnapshotStore<unknown>>;
    consumers: number;
    revision: number;
    stop?: () => void;
  }
  const records = new Map<string, ProjectionRecord>();
  const localValue = (key: string): unknown => {
    if (key === 'actionCards') return foldDshActionCards(durableEvents(source));
    return undefined;
  };
  const refreshHost = async (
    key: string,
    current: { readonly store: ReturnType<typeof createSnapshotStore<unknown>>; revision: number },
    revision: number,
  ): Promise<void> => {
    const shell = typeof window === 'undefined' ? undefined : window.yunaShell;
    if (!shell) return;
    try {
      const response = await shell.invoke('dsh:readSessionProjections', { threadId: sessionId, keys: [key] });
      if (!response || typeof response !== 'object' || (response as { ok?: unknown }).ok !== true) return;
      if (current.revision !== revision) return;
      const values = (response as { values?: unknown }).values;
      if (!values || typeof values !== 'object' || !Object.hasOwn(values, key)) return;
      const next = (values as Record<string, unknown>)[key];
      if (!Object.is(current.store.getSnapshot(), next)) current.store.set(next);
    } catch {
      // Host projection unavailable: retain synchronous local projections such as actionCards.
    }
  };
  /** 单个快照源的订阅生命周期；首个消费者建立事件订阅并主动刷新一次。 */
  const subscribeFace = (
    key: string,
    current: ProjectionRecord,
    listener: () => void,
  ): (() => void) => {
    current.consumers += 1;
    const off = current.store.subscribe(listener);
    if (current.consumers === 1) {
      const refresh = (): void => {
        current.revision += 1;
        const revision = current.revision;
        const local = localValue(key);
        if (local !== undefined && !Object.is(current.store.getSnapshot(), local)) current.store.set(local);
        void refreshHost(key, current, revision);
      };
      current.stop = source.subscribe(refresh);
      refresh();
    }
    let disposed = false;
    return () => {
      if (disposed) return;
      disposed = true;
      off();
      current.consumers -= 1;
      if (current.consumers === 0) {
        current.stop?.();
        current.stop = undefined;
        current.revision += 1;
      }
    };
  };
  return {
    faceOf(key: string): ObservableSnapshot<unknown> {
      let record = records.get(key);
      if (!record) {
        const store = createSnapshotStore<unknown>(localValue(key));
        const created: ProjectionRecord = {
          face: {
            getSnapshot: store.getSnapshot,
            subscribe: (listener: () => void): (() => void) => subscribeFace(key, created, listener),
          },
          store,
          consumers: 0,
          revision: 0,
        };
        records.set(key, created);
        record = created;
      }
      return record.face;
    },
  };
}

/** 按 IDE 驱动生成 session face；缺失动作保持明确失败。 */
export function createDshSessionFace(
  sessionId: string,
  driver: DshSessionDriver | undefined,
  fallbackSnapshot: ObservableSnapshot<DshSessionSnapshot>,
  owner: DshSessionGenerationOwner,
  eventSource?: DshSessionEventSource,
): DshCreatedSessionFace {
  const baseSnapshot = driver?.snapshot ?? fallbackSnapshot;
  const projections: DshProjectionsFace = driver?.projections
    ?? createDshEventProjectionFace(sessionId, eventSource ?? driver?.eventSource ?? EMPTY_EVENT_SOURCE);
  const submissions = new Map<string, DshSubmissionRecord>();
  const publication = createSnapshotStore<DshSessionSnapshot>(baseSnapshot.getSnapshot());
  let latestBase = baseSnapshot.getSnapshot();
  let localPromptError: DshSessionSnapshot['promptError'] = null;
  let acceptedSubmissions: readonly DshPendingSubmission[] = [];
  let nextRequestId = 1;

  /** 统一从底层快照、本地提交回显和尚未被驱动快照吸收的错误合成公开值。 */
  const composeSnapshot = (base: DshSessionSnapshot): DshSessionSnapshot => ({
    ...base,
    pendingSubmissions: acceptedSubmissions,
    promptError: localPromptError ?? base.promptError,
  });
  /** 发布当前快照；只修改公开状态，不触碰驱动持有的真实数据。 */
  const publish = (): void => {
    publication.set(composeSnapshot(latestBase));
  };
  /** 底层快照变化后重新投影，保留 accepted echo 的插入顺序。 */
  const onBaseSnapshot = (): void => {
    latestBase = baseSnapshot.getSnapshot();
    publish();
  };
  const unsubscribeBase = baseSnapshot.subscribe(onBaseSnapshot);

  /** 生成宿主范围内唯一的提交请求标识，供 prompt 与回显关联。 */
  const mintRequestId = (): string => {
    const cryptoApi = globalThis.crypto;
    if (cryptoApi !== undefined && typeof cryptoApi.randomUUID === 'function') return cryptoApi.randomUUID();
    const value = `ide-${sessionId}-${nextRequestId}`;
    nextRequestId += 1;
    return value;
  };
  /** 重新生成已接受提交的只读快照，保持原始 prompt 顺序。 */
  const refreshAcceptedSubmissions = (): void => {
    const next: DshPendingSubmission[] = [];
    for (const record of submissions.values()) {
      if (record.accepted && !record.done) next.push(record.echo);
    }
    acceptedSubmissions = next;
  };
  /** 调用方回调失败只记录日志，不能破坏提交状态机或产生未处理异常。 */
  const reportRetirement = (requestId: string, record: DshSubmissionRecord, retirement: DshPendingSubmissionRetirement): void => {
    try { record.onRetire?.(retirement); }
    catch (error) { console.error(`[dsh-session] submission retirement callback failed for "${requestId}"`, error); }
  };
  /** 以一次 durable/queue 证明接受提交；receipt 与 inbox 谁先到都只通知一次。 */
  const acceptSubmission = (record: DshSubmissionRecord): void => {
    if (record.done || record.accepted) return;
    record.accepted = true;
    refreshAcceptedSubmissions();
    publish();
    if (!record.acceptedNotified) {
      record.acceptedNotified = true;
      try { record.onAccept?.(); }
      catch (error) { console.error(`[dsh-session] submission acceptance callback failed for "${record.echo.requestId}"`, error); }
    }
  };
  /** 单点退休：先释放观察口和回显，再向调用方交付唯一终态。 */
  const finishSubmission = (requestId: string, record: DshSubmissionRecord, retirement: DshPendingSubmissionRetirement): void => {
    if (record.done) return;
    record.done = true;
    record.scheduledRetirement = undefined;
    const unsubscribe = record.unsubscribe;
    record.unsubscribe = undefined;
    submissions.delete(requestId);
    refreshAcceptedSubmissions();
    publish();
    try { unsubscribe?.(); } catch (error) { console.error(`[dsh-session] submit observer cleanup failed for "${requestId}"`, error); }
    reportRetirement(requestId, record, retirement);
  };
  /** 已观察到真实消息时锁定首次证明，异步消除 echo 与持久节点的一帧重叠。 */
  const observeSubmission = (requestId: string, record: DshSubmissionRecord, attachments: readonly (DshImageAttachmentRef | DshFileAttachmentRef)[]): void => {
    if (record.done || record.retiring) return;
    acceptSubmission(record);
    if (record.done || record.retiring) return;
    record.retiring = true;
    record.scheduledRetirement = { reason: 'observed', attachments: [...attachments] };
    queueMicrotask(() => {
      if (record.done) return;
      const settled = submissions.get(requestId) === record;
      if (settled && record.scheduledRetirement !== undefined) {
        finishSubmission(requestId, record, record.scheduledRetirement);
      }
    });
  };
  /** prompt 拒绝、abort、异常或发送前放弃时按官方语义退休未观察到的回显。 */
  const failSubmission = (requestId: string, record: DshSubmissionRecord): void => {
    if (record.done || record.retiring) return;
    record.retiring = true;
    record.scheduledRetirement = { reason: 'failed' };
    finishSubmission(requestId, record, record.scheduledRetirement);
  };

  /** 登记回显并覆盖唯一的 pre-prompt 放弃口。 */
  const beginSubmission = (input: DshBeginSubmissionInput): DshSubmissionHandle => {
    const requestId = mintRequestId();
    const running = latestBase.running;
    const placement: DshPendingSubmission['placement'] = running
      ? (input.mode === 'steer' ? 'steering' : 'queued')
      : 'transcript';
    const record: DshSubmissionRecord = {
      echo: {
        requestId, placement, time: Date.now(), text: input.text,
        attachments: [...input.attachments] as readonly DshPendingSubmissionAttachment[],
      },
      onAccept: input.onAccept,
      onRetire: input.onRetire,
      accepted: false,
      acceptedNotified: false,
      retiring: false,
      done: false,
    };
    submissions.set(requestId, record);
    if (driver?.watchSubmission !== undefined) {
      const observer: DshSubmissionObserver = {
        accepted: () => acceptSubmission(record),
        observed: attachments => observeSubmission(requestId, record, attachments),
      };
      try {
        const unsubscribe = driver.watchSubmission({ requestId, placement, observer, owner });
        record.unsubscribe = unsubscribe;
        // 观察口允许同步回报 accepted/observed；此时仍必须保存并在退休时释放返回的 disposer。
        if (record.done) {
          record.unsubscribe = undefined;
          unsubscribe();
        }
      } catch (error) {
        console.error(`[dsh-session] submit observer registration failed for "${requestId}"`, error);
      }
    }
    return {
      requestId,
      abandon(): void { failSubmission(requestId, record); },
    };
  };

  return {
    sessionId,
    projections,
    getSnapshot: publication.getSnapshot,
    subscribe: publication.subscribe,
    beginSubmission,
    async prompt(content, mode, signal, requestId): Promise<DshRemoteResult<{ accepted: true }>> {
      localPromptError = null;
      publish();
      const record = requestId === undefined ? undefined : submissions.get(requestId);
      let result: DshRemoteResult<{ accepted: true }>;
      if (driver?.prompt === undefined) {
        result = {
          ok: false,
          error: { code: 'ide-session-unsupported', message: `IDE session "${sessionId}" does not implement session.prompt` },
        };
      } else {
        try {
          const placement = record?.echo.placement
            ?? (latestBase.running ? (mode === 'steer' ? 'steering' : 'queued') : 'transcript');
          result = await driver.prompt({ content, mode, placement, signal, requestId, owner });
        } catch (error) {
          const failure: DshRemoteFailureValue = {
            code: 'ide-session-prompt-failed',
            message: error instanceof Error ? error.message : String(error),
          };
          result = { ok: false, error: failure };
        }
      }
      if (result.ok) {
        if (record !== undefined) acceptSubmission(record);
        return result;
      }
      localPromptError = { op: 'send', error: result.error };
      if (requestId !== undefined && record !== undefined) failSubmission(requestId, record);
      publish();
      return result;
    },
    readAttachment(attachment) {
      return driver?.readAttachment?.(attachment, owner) ?? unsupported(sessionId, 'session.readAttachment');
    },
    updateQueue(itemId, action) {
      return driver?.updateQueue?.(itemId, action, owner) ?? unsupported(sessionId, 'session.updateQueue');
    },
    async cancel(): Promise<DshRemoteResult<{ accepted: true }>> {
      let result: DshRemoteResult<{ accepted: true }>;
      if (driver?.cancel === undefined) {
        result = { ok: false, error: { code: 'ide-session-unsupported', message: `IDE session "${sessionId}" does not implement session.cancel` } };
      } else {
        try { result = await driver.cancel(owner); }
        catch (error) {
          result = { ok: false, error: { code: 'ide-session-cancel-failed', message: error instanceof Error ? error.message : String(error) } };
        }
      }
      if (!result.ok) {
        localPromptError = { op: 'stop', error: result.error };
        publish();
      }
      return result;
    },
    rename(title) {
      return driver?.rename?.(title, owner) ?? unsupported(sessionId, 'session.rename');
    },
    loadOlder(options) {
      if (driver?.loadOlder === undefined) return Promise.reject(new Error(`IDE session "${sessionId}" does not implement session.loadOlder`));
      return driver.loadOlder(options, owner);
    },
    consumeOlder() {
      return driver?.consumeOlder?.(owner) ?? false;
    },
    loadThrough(seq) {
      if (driver?.loadThrough === undefined) return Promise.reject(new Error(`IDE session "${sessionId}" does not implement session.loadThrough`));
      return driver.loadThrough(seq, owner);
    },
    command(line) {
      return driver?.command?.(line, owner) ?? unsupported(sessionId, 'session.command');
    },
    dispose(): void {
      unsubscribeBase();
      for (const [requestId, record] of [...submissions]) {
        if (record.done) continue;
        if (record.scheduledRetirement !== undefined) finishSubmission(requestId, record, record.scheduledRetirement);
        else failSubmission(requestId, record);
      }
    },
  };
}

/** 创建独立会话尚未收到宿主状态更新时使用的完整默认快照。 */
export function createDefaultDshSessionSnapshot(sessionId: string): DshSessionSnapshot {
  return {
    sessionId,
    pendingSubmissions: [],
    running: false,
    subagent: null,
    removed: false,
    openState: 'cold',
    openError: null,
    hasMore: false,
    historyWasPartial: false,
    loadingOlder: false,
    historyLoadStatus: 'idle',
    promptError: null,
    blank: true,
    lastAgentError: null,
    promptAttempted: false,
    awaitingFirstTurn: false,
  };
}

/** 创建外部同步的 session 快照驱动，供应用级桥接使用。 */
export function createDshSessionSnapshotDriver(sessionId: string): {
  readonly driver: DshSessionDriver;
  setSnapshot(next: DshSessionSnapshot): void;
} {
  const store = createSnapshotStore(createDefaultDshSessionSnapshot(sessionId));
  return {
    driver: { snapshot: { getSnapshot: store.getSnapshot, subscribe: store.subscribe } },
    setSnapshot(next): void { store.set(next); },
  };
}
