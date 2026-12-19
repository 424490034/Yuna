import type { DshEventWindowChange, DshEventWindowSnapshot, DshSessionEventEntry } from '../../../../../../../../../shared/ide/dshSessionEventTypes';
/** DSH 客户端 sessions 服务的公开类型面。 */
import type { ObservableSnapshot } from '../dshClientStoreBridge';

/** 会话引用来源允许插件通过声明合并扩展。 */
export type DshSessionReferenceSource = string;
/** 会话引用保留下来的计算面名称。 */
export type DshSessionRetainFacet = string;
/** 宿主会话清单当前是否已完成加载。 */
export type DshSessionListPhase = 'pending' | 'ready';
/** 会话事件窗口中的一项。 */
export type DshSessionEventLikeEntry = DshSessionEventEntry;
/** 会话事件窗口最新一次同步变化。 */
export type DshSessionEventChange = DshEventWindowChange;
/** 插件消费的连续会话事件窗口。 */
export type DshSessionEventWindow = DshEventWindowSnapshot;
/** 插件可观察的事件窗口源。 */
export type DshSessionEventSource = ObservableSnapshot<DshSessionEventWindow> & { dispose?(): void };
/** 宿主远调用成功分支。 */
export interface DshRemoteSuccess<T> { readonly ok: true; readonly value: T }
/** 宿主远调用失败分支。 */
export interface DshRemoteFailureValue { readonly code: string; readonly message: string }
/** 宿主远调用失败分支。 */
export interface DshRemoteFailure { readonly ok: false; readonly error: DshRemoteFailureValue }
/** 宿主远调用结果。 */
export type DshRemoteResult<T> = DshRemoteSuccess<T> | DshRemoteFailure;
/** DSH 持久化图片引用；attachmentId 由宿主附件存储签发。 */
export interface DshImageAttachmentRef {
  readonly attachmentId: string;
  readonly mediaType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
  readonly bytes: number;
  readonly width: number;
  readonly height: number;
  readonly name?: string;
  readonly originalDimensions?: { readonly width: number; readonly height: number };
}
/** DSH 持久化文件引用。 */
export interface DshFileAttachmentRef {
  readonly attachmentId: string;
  readonly name: string;
  readonly bytes: number;
}
/** 本地提交回显中的图片预览。 */
export interface DshPendingSubmissionImage {
  readonly previewUrl: string;
  readonly name?: string;
  readonly width?: number;
  readonly height?: number;
}
/** 提交回显按 prompt 顺序携带的图片或持久化文件。 */
export type DshPendingSubmissionAttachment =
  | { readonly type: 'image'; readonly value: DshPendingSubmissionImage }
  | { readonly type: 'file'; readonly value: DshFileAttachmentRef };
/** 提交回显在客户端固定的展示位置。 */
export type DshPendingSubmissionPlacement = 'transcript' | 'queued' | 'steering';
/** 宿主已接受、但尚未被持久消息或队列观察到的提交。 */
export interface DshPendingSubmission {
  readonly requestId: string;
  readonly placement: DshPendingSubmissionPlacement;
  readonly time: number;
  readonly text: string;
  readonly attachments: readonly DshPendingSubmissionAttachment[];
}
/** 提交回显退休原因；观察到真实消息时附带 admission 后的附件顺序。 */
export type DshPendingSubmissionRetirement =
  | {
    readonly reason: 'observed';
    readonly attachments: readonly (DshImageAttachmentRef | DshFileAttachmentRef)[];
  }
  | { readonly reason: 'failed' };
/** 开始一次本地提交回显所需的信息。 */
export interface DshBeginSubmissionInput {
  readonly mode: 'queue' | 'steer';
  readonly text: string;
  readonly attachments: readonly DshPendingSubmissionAttachment[];
  readonly onAccept?: () => void;
  readonly onRetire?: (retirement: DshPendingSubmissionRetirement) => void;
}
/** 提交回显的请求身份和预发送撤销口。 */
export interface DshSubmissionHandle { readonly requestId: string; abandon(): void }
/** 会话投影只读面。 */
export interface DshProjectionsFace { faceOf(key: string): ObservableSnapshot<unknown> }
/** 会话当前生命周期快照。 */
export interface DshSessionSnapshot {
  readonly sessionId: string;
  readonly pendingSubmissions: readonly DshPendingSubmission[];
  readonly running: boolean;
  readonly subagent: { readonly address: unknown } | null;
  readonly removed: boolean;
  readonly openState: 'cold' | 'loading' | 'open' | 'error';
  readonly openError: DshRemoteFailureValue | null;
  readonly hasMore: boolean;
  readonly historyWasPartial: boolean;
  readonly loadingOlder: boolean;
  readonly historyLoadStatus: 'idle' | 'loading' | 'pendingConsumption' | 'error';
  readonly promptError: { readonly op: 'send' | 'stop'; readonly error: DshRemoteFailureValue } | null;
  readonly blank: boolean;
  readonly lastAgentError: string | null;
  readonly promptAttempted: boolean;
  readonly awaitingFirstTurn: boolean;
}
/** 插件可调用的完整会话面。 */
export interface DshSessionFace extends ObservableSnapshot<DshSessionSnapshot> {
  readonly sessionId: string;
  readonly projections: DshProjectionsFace;
  beginSubmission(input: DshBeginSubmissionInput): DshSubmissionHandle;
  prompt(content: readonly unknown[], mode: 'queue' | 'steer', signal?: AbortSignal, requestId?: string): Promise<DshRemoteResult<{ accepted: true }>>;
  readAttachment(attachment: unknown): Promise<DshRemoteResult<{ attachment: unknown; data: Uint8Array }>>;
  updateQueue(itemId: string, action: unknown): Promise<DshRemoteResult<{ accepted: true }>>;
  cancel(): Promise<DshRemoteResult<{ accepted: true }>>;
  rename(title: string): Promise<DshRemoteResult<{ title: string; seq: number }>>;
  loadOlder(options?: { deferConsumption?: boolean }): Promise<void>;
  consumeOlder(): boolean;
  loadThrough(seq: number): Promise<void>;
  command(line: string): Promise<DshRemoteResult<{ matched: boolean }>>;
}
/** 仅宿主内部使用的代际令牌；阻止旧 face 的异步结果写入新代际。 */
export interface DshSessionGenerationOwner {
  readonly sessionId: string;
  isLive(): boolean;
}
/** IDE 驱动回报的提交证明；prompt 凭据或队列项均可先证明 accepted。 */
export interface DshSubmissionObserver {
  accepted(): void;
  observed(attachments: readonly (DshImageAttachmentRef | DshFileAttachmentRef)[]): void;
}
/** 一次提交观察所需的目标、展示位置和代际令牌。 */
export interface DshSubmissionWatchTarget {
  readonly requestId: string;
  readonly placement: DshPendingSubmissionPlacement;
  readonly observer: DshSubmissionObserver;
  readonly owner: DshSessionGenerationOwner;
}
/** 后台提交驱动收到的完整参数。 */
export interface DshSessionPromptDriverRequest {
  readonly content: readonly unknown[];
  readonly mode: 'queue' | 'steer';
  readonly placement: DshPendingSubmissionPlacement;
  readonly signal: AbortSignal | undefined;
  readonly requestId: string | undefined;
  readonly owner: DshSessionGenerationOwner;
}
/** IDE 提供给一个 retained session 的真实数据与动作。令牌只供宿主内部做代际隔离。 */
export interface DshSessionDriver {
  readonly snapshot: ObservableSnapshot<DshSessionSnapshot>;
  readonly eventSource?: DshSessionEventSource;
  readonly createEventSource?: (owner?: DshSessionGenerationOwner) => DshSessionEventSource;
  readonly projections?: DshProjectionsFace;
  watchSubmission?(target: DshSubmissionWatchTarget): () => void;
  prompt?(request: DshSessionPromptDriverRequest): Promise<DshRemoteResult<{ accepted: true }>>;
  readAttachment?(attachment: unknown, owner: DshSessionGenerationOwner): Promise<DshRemoteResult<{ attachment: unknown; data: Uint8Array }>>;
  updateQueue?(itemId: string, action: unknown, owner: DshSessionGenerationOwner): Promise<DshRemoteResult<{ accepted: true }>>;
  cancel?(owner: DshSessionGenerationOwner): Promise<DshRemoteResult<{ accepted: true }>>;
  rename?(title: string, owner: DshSessionGenerationOwner): Promise<DshRemoteResult<{ title: string; seq: number }>>;
  loadOlder?(options: { deferConsumption?: boolean } | undefined, owner: DshSessionGenerationOwner): Promise<void>;
  consumeOlder?(owner: DshSessionGenerationOwner): boolean;
  loadThrough?(seq: number, owner: DshSessionGenerationOwner): Promise<void>;
  command?(line: unknown, owner: DshSessionGenerationOwner): Promise<DshRemoteResult<{ matched: boolean }>>;
}
/** 官方 SessionBinding 的本地等价结构。 */
export interface DshSessionBinding {
  readonly sessionId: string;
  readonly session: DshSessionFace;
  readonly eventSource: DshSessionEventSource;
  readonly ctx: DshAgentContext;
}
/** Agent scope 上下文对外保持 Cordis 式动态属性读取。 */
export type DshAgentContext = Record<string, unknown>;
/** 一个保留钩子引用。 */
export interface DshSessionReference extends Disposable {
  readonly sessionId: string;
  readonly binding: DshSessionBinding;
  readonly ready: Promise<DshSessionBinding>;
  release(): void;
}
/** 保留引用所需参数。 */
export interface DshSessionRetainOptions {
  readonly source: DshSessionReferenceSource;
  readonly connection?: boolean;
  readonly facets?: Readonly<Partial<Record<DshSessionRetainFacet, true>>>;
  readonly signal?: AbortSignal;
}
/** 本地引用计数观察值。 */
export interface DshSessionRetainInfo {
  readonly referenceCount: number;
  readonly retainedBy: Readonly<Partial<Record<DshSessionReferenceSource, number>>>;
  readonly retainedFacets?: Readonly<Partial<Record<DshSessionRetainFacet, number>>>;
  readonly connectionCount?: number;
}
/** 会话清单摘要。 */
export interface DshSessionSummary {
  readonly id: string;
  readonly displayTitle: string;
  readonly title?: string;
  readonly cwd?: string;
  readonly running: boolean;
  readonly retainedBy: Readonly<Partial<Record<DshSessionReferenceSource, number>>>;
  readonly blank: boolean;
  readonly updatedAt: number;
  readonly projectionValues?: Readonly<Record<string, unknown>>;
  /** 末轮终态（来自 IDE 线程摘要；缺省表示无失败标记）。 */
  readonly turnStatus?: 'interrupted' | 'error' | 'aborted';
}
/** 官方会话清单快照，同时保留旧版 current/items 消费字段。 */
export interface DshSessionListState {
  readonly ids: readonly string[];
  readonly byId: Readonly<Record<string, DshSessionSummary>>;
  readonly phase: DshSessionListPhase;
  readonly projectionsBySession: Readonly<Record<string, unknown>>;
  readonly current?: { readonly id?: string };
  readonly items: readonly DshSessionSummary[];
}
/** IDE 同步到 sessions 服务的目录项。 */
export interface DshIdeSessionEntry {
  readonly id: string;
  readonly title?: string;
  readonly cwd?: string;
  readonly running?: boolean;
  readonly blank?: boolean;
  readonly updatedAt?: number;
  readonly projectionValues?: Readonly<Record<string, unknown>>;
  /** 末轮终态（来自 IDE 线程摘要；缺省表示无失败标记）。 */
  readonly turnStatus?: 'interrupted' | 'error' | 'aborted';
}
/** IDE 当前目录与选中会话。 */
export interface DshIdeSessionCatalog {
  readonly entries: readonly DshIdeSessionEntry[];
  readonly currentId?: string;
}

