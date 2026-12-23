/**
 * 保存参与者链纯逻辑：顺序执行、1500ms 超时熔断、异常隔离、取消语义。
 *
 * 官方语义锚点：
 * - textFileSaveParticipant.ts L55-79 按 ordinal 升序顺序 await，单参与者异常仅记日志后继续；
 * - mainThreadSaveParticipant.ts L33-47 单参与者带 1750ms 内层超时并以 token 取消；
 * - extHostDocumentSaveParticipant.ts L31 参与链 1500ms 熔断（超时后跳过剩余监听并继续保存）。
 * 本模块只做编排，不触碰模型与写盘，便于单测覆盖。
 */

/** 进度上报最小面（官方 IProgress 子集） */
export interface SaveParticipantProgress {
  /** 上报进度消息 */
  report(value: { message?: string }): void;
}

/** 取消令牌最小面（官方 CancellationToken 子集） */
export interface SaveParticipantToken {
  /** 是否已请求取消 */
  readonly isCancellationRequested: boolean;
}

/** 单个保存参与者（官方 ITextFileSaveParticipant 结构化子集） */
export interface SaveParticipantLike<TModel = unknown, TContext = unknown> {
  /** 执行顺序（越小越先；缺省 0） */
  readonly ordinal?: number;
  /** 参与保存（可改写模型内容） */
  participate(
    model: TModel,
    context: TContext,
    progress: SaveParticipantProgress,
    token: SaveParticipantToken
  ): Promise<void>;
}

/** 参与链参数 */
export interface RunSaveParticipantChainParams<TModel, TContext> {
  /** 参与者集合（调用时快照，执行期新增不生效） */
  participants: readonly SaveParticipantLike<TModel, TContext>[];
  /** 待保存模型（透传给参与者） */
  model: TModel;
  /** 保存上下文（reason / savedFrom 等） */
  context: TContext;
  /** 进度上报 */
  progress: SaveParticipantProgress;
  /** 外部取消令牌（缺省不取消） */
  token?: SaveParticipantToken | null;
  /** 链级熔断时长（毫秒；<=0 表示不熔断） */
  timeoutMs?: number;
  /** 单参与异常上报（缺省静默隔离） */
  reportError?: (error: unknown) => void;
}

/** 参与链执行结果 */
export interface SaveParticipantChainResult {
  /** 成功完成的参与者数 */
  completed: number;
  /** 被隔离的异常数 */
  errors: number;
  /** 是否发生超时熔断 */
  timedOut: boolean;
  /** 是否提前终止（外部取消或熔断） */
  cancelled: boolean;
}

/** 默认熔断时长（与官方 onWillSave 参与链同口径） */
export const SAVE_PARTICIPANT_TIMEOUT_MS = 1500;

/** 超时哨兵（用于 race 区分「参与者完成」与「熔断到期」） */
const TIMEOUT_SENTINEL = Symbol('save-participant-timeout');

/**
 * 顺序执行保存参与链。
 *
 * 语义：
 * - 参与者按 ordinal 升序执行，前一个 await 完成后才进入下一个；
 * - 任一参与者抛错只计数并上报，不影响后续参与者；
 * - 达到 timeoutMs 时停止等待当前参与者、跳过剩余参与者，函数正常返回（调用方继续保存）；
 * - 外部 token 取消时在参与者边界停止，已开始的参与者仍以 timeoutMs 兜底。
 */
export async function runSaveParticipantChain<TModel, TContext>(
  params: RunSaveParticipantChainParams<TModel, TContext>
): Promise<SaveParticipantChainResult> {
  const { participants, model, context, progress, token, timeoutMs = SAVE_PARTICIPANT_TIMEOUT_MS, reportError } = params;
  // 参与者顺序快照：执行期新增/移除不影响本轮
  const ordered = [...participants].sort((a, b) => (a.ordinal ?? 0) - (b.ordinal ?? 0));
  let timedOut = false;
  let cancelled = token?.isCancellationRequested === true;
  let completed = 0;
  let errors = 0;
  // 熔断到期回调（仅超时触发一次）
  let expireDeadline: (() => void) | null = null;
  const deadline = new Promise<typeof TIMEOUT_SENTINEL>((resolve) => {
    expireDeadline = () => resolve(TIMEOUT_SENTINEL);
  });
  let timer: ReturnType<typeof setTimeout> | null = null;
  if (ordered.length > 0 && timeoutMs > 0) {
    timer = setTimeout(() => {
      timedOut = true;
      expireDeadline?.();
    }, timeoutMs);
    // 定时器不阻止进程退出（Node/测试环境）
    (timer as { unref?: () => void }).unref?.();
  }
  try {
    for (const participant of ordered) {
      // 参与者边界检查外部取消（单参与者内部由 deadline 兜底）
      if (cancelled || token?.isCancellationRequested === true) {
        cancelled = true;
        break;
      }
      // 传给参与者的令牌：熔断/取消后立即置位
      const innerToken: SaveParticipantToken = {
        get isCancellationRequested() {
          return timedOut || cancelled || token?.isCancellationRequested === true;
        },
      };
      try {
        const outcome = await Promise.race([
          Promise.resolve(participant.participate(model, context, progress, innerToken)),
          deadline,
        ]);
        if (outcome === TIMEOUT_SENTINEL) {
          timedOut = true;
          cancelled = true;
          break;
        }
        completed += 1;
      } catch (error) {
        // 单参与者异常隔离：计数上报后继续下一个
        errors += 1;
        reportError?.(error);
      }
    }
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
  return { completed, errors, timedOut, cancelled: cancelled || timedOut };
}

/** monaco 文本模型最小面（只读快照亦满足） */
export type IdeTextEditorModelLike = {
  readonly isForSimpleWidget?: boolean;
  isTooLargeForSyncing?(): boolean;
  getValue?(): string;
  pushStackElement?(): void;
};

/** 官方 ITextFileEditorModel 兼容对象 */
export interface IdeSaveModelLike {
  resource: unknown;
  textEditorModel: IdeTextEditorModelLike;
  isDirty(): boolean;
  createSnapshot(): { read(): string | null };
}

/** 保存参与者上下文（SaveReason.EXPLICIT = 1） */
export interface IdeSaveContextLike {
  reason: number;
  savedFrom?: unknown;
}

/** 官方 IModelService 最小面 */
export interface IdeModelServiceLike {
  getModel(resource: unknown): IdeTextEditorModelLike | null;
}

/** 读取模型缓冲内容（无 getValue 的快照返回 null） */
export function readTextValue(model: IdeTextEditorModelLike): string | null {
  return typeof model.getValue === 'function' ? model.getValue() : null;
}

/** 最小只读快照（无 monaco 模型时满足 shouldSynchronizeModel 的非空约束） */
export function createReadonlyTextModel(): IdeTextEditorModelLike {
  return { isForSimpleWidget: false, isTooLargeForSyncing: () => false };
}

/** 构造官方 ITextFileEditorModel 兼容对象（参与链与快照消费） */
export function createSaveModelLike(
  resource: unknown,
  textEditorModel: IdeTextEditorModelLike,
  isDirty: () => boolean
): IdeSaveModelLike {
  return {
    resource,
    textEditorModel,
    isDirty,
    createSnapshot: () => {
      const value = readTextValue(textEditorModel) ?? '';
      let consumed = false;
      return {
        read: () => {
          if (consumed) {
            return null;
          }
          consumed = true;
          return value;
        },
      };
    },
  };
}
