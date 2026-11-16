// info 浏览器控制命令待回执登记表：按窗口聚合同步清理、超时与错误分类
// info 本文件不依赖 Electron，便于单独验证悬挂与内存增长场景

/** 命令默认超时（毫秒） */
export const DEFAULT_BROWSER_COMMAND_TIMEOUT_MS = 20_000;

/** 命令错误分类 */
export type BrowserCommandErrorCode =
  | 'command-timeout'
  | 'unresponsive'
  | 'no-window'
  | 'window-destroyed'
  | 'stale-target'
  | 'busy'
  | 'rejected';

/** 命令返回结构（成功与失败字段稳定） */
export interface BrowserCommandResult {
  /** 是否成功 */
  ok: boolean;
  /** 成功结果 */
  result?: unknown;
  /** 失败原因 */
  error?: string;
  /** 失败分类 */
  errorCode?: BrowserCommandErrorCode;
}

/** 超时输入：数字或含超时字段/共享截止时间/快速读标记/调用方标识的对象 */
export type BrowserCommandTimeoutInput =
  | number
  | {
      timeoutMs?: number;
      deadlineAt?: number;
      quickRead?: boolean;
      /** 调用方标识（用于区分同一标签上的自身并发与其它调用方占用） */
      owner?: string;
    };

/** 各错误分类的默认文案 */
const DEFAULT_ERROR_TEXT: Record<BrowserCommandErrorCode, string> = {
  'command-timeout': 'command-timeout',
  unresponsive: 'browser-read-unresponsive',
  'no-window': 'browser-window-not-open',
  'window-destroyed': 'browser-window-destroyed',
  'stale-target': 'browser-tab-stale',
  busy: 'browser-tab-busy',
  rejected: 'command-failed',
};

/** 读取入参中的共享截止时间（无则为 undefined） */
export function resolveBrowserCommandDeadline(
  input?: BrowserCommandTimeoutInput,
): number | undefined {
  if (!input || typeof input === 'number') {
    return undefined;
  }
  const deadlineAt = input.deadlineAt;
  return typeof deadlineAt === 'number' && Number.isFinite(deadlineAt)
    ? deadlineAt
    : undefined;
}

/** 是否为快速读命令（超时归类为 unresponsive） */
export function isBrowserQuickReadTimeout(
  input?: BrowserCommandTimeoutInput,
): boolean {
  return typeof input === 'object' && input !== null && input.quickRead === true;
}

/** 解析命令超时（默认 20 秒，显式值优先，并被共享截止时间收紧） */
export function resolveBrowserCommandTimeout(input?: BrowserCommandTimeoutInput): number {
  const raw = typeof input === 'number' ? input : input?.timeoutMs;
  const base =
    typeof raw === 'number' && Number.isFinite(raw) && raw > 0
      ? Math.floor(raw)
      : DEFAULT_BROWSER_COMMAND_TIMEOUT_MS;
  const deadlineAt = resolveBrowserCommandDeadline(input);
  if (deadlineAt === undefined) {
    return base;
  }
  return Math.max(0, Math.min(base, Math.floor(deadlineAt - Date.now())));
}

/** 构造失败结果 */
export function createBrowserCommandError(
  errorCode: BrowserCommandErrorCode,
  error?: string,
): BrowserCommandResult {
  return { ok: false, error: error ?? DEFAULT_ERROR_TEXT[errorCode], errorCode };
}

/** 构造成功结果 */
export function createBrowserCommandSuccess(result?: unknown): BrowserCommandResult {
  return { ok: true, ...(result !== undefined ? { result } : {}) };
}

/** 标签目标占用信息（用于 busy 快速失败时指名占用者） */
export interface BrowserCommandTargetClaim {
  /** 占用命令 id */
  commandId: string;
  /** 占用命令类型 */
  commandType: string;
  /** 占用调用方标识（未知时缺省） */
  ownerId?: string;
  /** 开始占用时间戳 */
  startedAt: number;
}

/** 登记结果 */
export interface BrowserCommandRegisterOutcome {
  /** 是否成功登记 */
  ok: boolean;
  /** 失败原因：重复命令 id 或目标被占用 */
  reason?: 'duplicate' | 'busy';
  /** 目标占用者（reason 为 busy 时提供） */
  occupant?: BrowserCommandTargetClaim;
}

/** 登记项 */
interface PendingEntry {
  /** 宿主 key */
  hostKey: string;
  /** 目标键（宿主 + 标签页，用于陈旧目标追踪） */
  targetKey?: string;
  /** 命令目标标签页 id */
  tabId?: string;
  /** 唤醒器 */
  resolve: (result: BrowserCommandResult) => void;
  /** 超时定时器 */
  timer: ReturnType<typeof setTimeout>;
}

/** 定时器依赖（测试可注入） */
export interface BrowserCommandPendingRegistryOptions {
  /** 创建定时器 */
  setTimeoutFn?: (handler: () => void, timeoutMs: number) => ReturnType<typeof setTimeout>;
  /** 清理定时器 */
  clearTimeoutFn?: (timer: ReturnType<typeof setTimeout>) => void;
}

/** 登记入参 */
export interface RegisterBrowserCommandInput {
  /** 宿主 key */
  hostKey: string;
  /** 命令 id */
  commandId: string;
  /** 超时（毫秒） */
  timeoutMs: number;
  /** 共享截止时间（毫秒时间戳，可选） */
  deadlineAt?: number;
  /** 是否为快速读命令（超时归类为 unresponsive） */
  quickRead?: boolean;
  /** 目标键（宿主 + 标签页，用于陈旧目标追踪） */
  targetKey?: string;
  /** 命令目标标签页 id */
  tabId?: string;
  /** 命令类型（busy 错误中指名著占用者） */
  commandType?: string;
  /** 调用方标识（区分自身并发与其它调用方占用） */
  ownerId?: string;
  /** 唤醒器 */
  resolve: (result: BrowserCommandResult) => void;
}

/** 命令待回执登记表 */
export class BrowserCommandPendingRegistry {
  /** commandId → 登记项 */
  private readonly pending = new Map<string, PendingEntry>();

  /** 宿主 → 命令 id 集合 */
  private readonly byHost = new Map<string, Set<string>>();

  /** 目标键 → 当前占用者（同一标签同时只允许一条命令执行） */
  private readonly targetClaims = new Map<string, BrowserCommandTargetClaim>();

  /** 创建定时器 */
  private readonly setTimeoutFn: (
    handler: () => void,
    timeoutMs: number,
  ) => ReturnType<typeof setTimeout>;

  /** 清理定时器 */
  private readonly clearTimeoutFn: (timer: ReturnType<typeof setTimeout>) => void;

  constructor(options: BrowserCommandPendingRegistryOptions = {}) {
    this.setTimeoutFn = options.setTimeoutFn ?? ((handler, timeoutMs) => setTimeout(handler, timeoutMs));
    this.clearTimeoutFn = options.clearTimeoutFn ?? ((timer) => clearTimeout(timer));
  }

  /**
   * 尝试登记一条待回执命令。
   * 目标已有在途命令时不排队，直接返回占用者，由调用方立即失败。
   */
  tryRegister(input: RegisterBrowserCommandInput): BrowserCommandRegisterOutcome {
    if (this.pending.has(input.commandId)) {
      return { ok: false, reason: 'duplicate' };
    }
    if (input.targetKey) {
      const occupant = this.targetClaims.get(input.targetKey);
      if (occupant) {
        return { ok: false, reason: 'busy', occupant };
      }
    }
    const remaining =
      input.deadlineAt === undefined
        ? input.timeoutMs
        : Math.max(0, Math.min(input.timeoutMs, input.deadlineAt - Date.now()));
    const timer = this.setTimeoutFn(() => {
      this.settle(
        input.commandId,
        input.quickRead
          ? createBrowserCommandError(
              'unresponsive',
              `unresponsive: ${input.commandId} did not answer within its read budget. ` +
                'Call reload or navigate (goto) to reload the page, or close the tab and open it again.',
            )
          : createBrowserCommandError('command-timeout'),
      );
    }, remaining);
    (timer as unknown as { unref?: () => void }).unref?.();
    this.pending.set(input.commandId, {
      hostKey: input.hostKey,
      ...(input.targetKey ? { targetKey: input.targetKey } : {}),
      ...(input.tabId ? { tabId: input.tabId } : {}),
      ...(input.commandType ? { commandType: input.commandType } : {}),
      ...(input.ownerId ? { ownerId: input.ownerId } : {}),
      resolve: input.resolve,
      timer,
    });
    let hostCommands = this.byHost.get(input.hostKey);
    if (!hostCommands) {
      hostCommands = new Set<string>();
      this.byHost.set(input.hostKey, hostCommands);
    }
    hostCommands.add(input.commandId);
    if (input.targetKey) {
      this.targetClaims.set(input.targetKey, {
        commandId: input.commandId,
        commandType: input.commandType ?? 'command',
        ...(input.ownerId ? { ownerId: input.ownerId } : {}),
        startedAt: Date.now(),
      });
    }
    return { ok: true };
  }

  /** 登记一条待回执命令（截止时间已过时按 0 毫秒立即失败，避免空等） */
  register(input: RegisterBrowserCommandInput): boolean {
    return this.tryRegister(input).ok;
  }

  /** 读取目标当前占用者（无占用返回 undefined） */
  getTargetOccupant(targetKey: string): BrowserCommandTargetClaim | undefined {
    return this.targetClaims.get(targetKey);
  }

  /** 读取当前被占用的目标数量 */
  countTargets(): number {
    return this.targetClaims.size;
  }

  /** 回执或超时后结算 */
  settle(commandId: string, result: BrowserCommandResult): boolean {
    const entry = this.pending.get(commandId);
    if (!entry) {
      return false;
    }
    this.clearTimeoutFn(entry.timer);
    this.pending.delete(commandId);
    const hostCommands = this.byHost.get(entry.hostKey);
    if (hostCommands) {
      hostCommands.delete(commandId);
      if (hostCommands.size === 0) {
        this.byHost.delete(entry.hostKey);
      }
    }
    if (entry.targetKey && this.targetClaims.get(entry.targetKey)?.commandId === commandId) {
      this.targetClaims.delete(entry.targetKey);
    }
    entry.resolve(result);
    return true;
  }

  /** 清理某窗口的全部待回执命令 */
  rejectHost(hostKey: string, result: BrowserCommandResult): number {
    const hostCommands = this.byHost.get(hostKey);
    if (!hostCommands) {
      return 0;
    }
    const commandIds = [...hostCommands];
    for (const commandId of commandIds) {
      this.settle(commandId, result);
    }
    return commandIds.length;
  }

  /** 清理全部待回执命令 */
  clear(result: BrowserCommandResult = createBrowserCommandError('window-destroyed')): number {
    const commandIds = [...this.pending.keys()];
    for (const commandId of commandIds) {
      this.settle(commandId, result);
    }
    return commandIds.length;
  }

  /** 读取某窗口的待回执数量 */
  countHost(hostKey: string): number {
    return this.byHost.get(hostKey)?.size ?? 0;
  }

  /** 是否存在某窗口的待回执命令 */
  hasHostPending(hostKey: string): boolean {
    return this.countHost(hostKey) > 0;
  }

  /** 指定命令是否仍在等待回执 */
  has(commandId: string): boolean {
    return this.pending.has(commandId);
  }

  /** 读取指定命令的目标键（用于回执失败时标记陈旧标签） */
  getTargetKey(commandId: string): string | undefined {
    return this.pending.get(commandId)?.targetKey;
  }

  /** 读取指定命令的目标标签页 id */
  getTargetTabId(commandId: string): string | undefined {
    return this.pending.get(commandId)?.tabId;
  }

  /** 读取全部待回执数量 */
  size(): number {
    return this.pending.size;
  }
}
