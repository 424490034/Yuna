/**
 * 调试会话状态机（DAP）
 *
 * 口径：
 * - 只负责会话阶段、断点登记与常用请求编排，传输与报文编解码在协议层；
 * - 断点以「源文件路径 → 行号数组」登记，响应中的 verified 状态回写；
 * - 会话终止后拒绝一切新请求，避免向已断开的适配器发帧。
 */

/** 依赖的请求发送能力 */
export interface DapRequester {
  /** 发送请求 */
  request(command: string, args?: Record<string, unknown>): Promise<{
    /** 响应体 */
    body?: Record<string, unknown>;
  }>;
}

/** 会话阶段 */
export type DapSessionState = 'inactive' | 'initializing' | 'active' | 'terminated';

/** 会话选项 */
export interface DapSessionOptions {
  /** 客户端标识 */
  clientId: string;
  /** 适配器标识 */
  adapterId: string;
  /** 路径格式 */
  pathFormat?: 'path' | 'uri';
  /** 行号是否从 1 开始 */
  linesStartAt1?: boolean;
}

/** 断点登记项 */
export interface DapBreakpointRecord {
  /** 行号 */
  line: number;
  /** 是否已由适配器确认 */
  verified: boolean;
  /** 适配器断点编号 */
  id?: number;
  /** 未确认原因 */
  message?: string;
}

/** 栈帧 */
export interface DapStackFrame {
  /** 帧编号 */
  id: number;
  /** 帧名 */
  name: string;
  /** 源文件路径 */
  sourcePath?: string;
  /** 行号 */
  line: number;
  /** 列号 */
  column: number;
}

/** 调试会话 */
export interface DapSession {
  /** 当前阶段 */
  state(): DapSessionState;
  /** 适配器能力 */
  capabilities(): Record<string, unknown>;
  /** 初始化握手 */
  initialize(): Promise<Record<string, unknown>>;
  /** 结束配置阶段 */
  configurationDone(): Promise<void>;
  /** 设置断点 */
  setBreakpoints(sourcePath: string, lines: readonly number[]): Promise<readonly DapBreakpointRecord[]>;
  /** 读取已登记断点 */
  breakpointsFor(sourcePath: string): readonly DapBreakpointRecord[];
  /** 读取线程列表 */
  threads(): Promise<readonly { id: number; name: string }[]>;
  /** 读取调用栈 */
  stackTrace(threadId: number, startFrame?: number, levels?: number): Promise<readonly DapStackFrame[]>;
  /** 继续执行 */
  continueExecution(threadId: number): Promise<void>;
  /** 终止会话 */
  terminate(): Promise<void>;
}

/** 读取数字字段 */
function readNumber(source: Record<string, unknown> | undefined, key: string, fallback: number): number {
  const value = source?.[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** 读取字符串字段 */
function readString(source: Record<string, unknown> | undefined, key: string): string | undefined {
  const value = source?.[key];
  return typeof value === 'string' ? value : undefined;
}

/** 读取对象字段 */
function readRecord(source: unknown): Record<string, unknown> | undefined {
  return typeof source === 'object' && source !== null ? (source as Record<string, unknown>) : undefined;
}

/**
 * 创建调试会话
 *
 * @param requester 请求发送能力
 * @param options 会话选项
 * @returns 会话
 */
export function createDapSession(requester: DapRequester, options: DapSessionOptions): DapSession {
  let current: DapSessionState = 'inactive';
  let capabilitySet: Record<string, unknown> = {};
  const breakpoints = new Map<string, DapBreakpointRecord[]>();

  /** 确保会话可发请求 */
  const assertUsable = (): void => {
    if (current === 'terminated') throw new Error('会话已终止');
  };

  /** 初始化握手 */
  const initialize = async (): Promise<Record<string, unknown>> => {
    if (current === 'active') return capabilitySet;
    assertUsable();
    current = 'initializing';
    const response = await requester.request('initialize', {
      clientID: options.clientId,
      adapterID: options.adapterId,
      pathFormat: options.pathFormat ?? 'path',
      linesStartAt1: options.linesStartAt1 ?? true,
      columnsStartAt1: true,
      supportsRunInTerminalRequest: false,
    });
    capabilitySet = response.body ?? {};
    current = 'active';
    return capabilitySet;
  };

  /** 结束配置阶段 */
  const configurationDone = async (): Promise<void> => {
    assertUsable();
    if (current !== 'active') throw new Error('会话尚未就绪');
    if (capabilitySet.supportsConfigurationDoneRequest !== true) return;
    await requester.request('configurationDone', {});
  };

  /** 设置断点 */
  const setBreakpoints = async (
    sourcePath: string,
    lines: readonly number[],
  ): Promise<readonly DapBreakpointRecord[]> => {
    assertUsable();
    const unique = [...new Set(lines.filter((line) => Number.isInteger(line) && line > 0))].sort((a, b) => a - b);
    const response = await requester.request('setBreakpoints', {
      source: { path: sourcePath },
      breakpoints: unique.map((line) => ({ line })),
      lines: unique,
    });
    const raw = response.body?.breakpoints;
    const records: DapBreakpointRecord[] = unique.map((line, index) => {
      const item = Array.isArray(raw) ? readRecord(raw[index]) : undefined;
      return {
        line,
        verified: item?.verified === true,
        id: typeof item?.id === 'number' ? item.id : undefined,
        message: readString(item, 'message'),
      };
    });
    breakpoints.set(sourcePath, records);
    return records;
  };

  /** 读取断点 */
  const breakpointsFor = (sourcePath: string): readonly DapBreakpointRecord[] =>
    breakpoints.get(sourcePath)?.slice() ?? [];

  /** 读取线程 */
  const threads = async (): Promise<readonly { id: number; name: string }[]> => {
    assertUsable();
    const response = await requester.request('threads', {});
    const raw = response.body?.threads;
    if (!Array.isArray(raw)) return [];
    return raw
      .map((item) => readRecord(item))
      .filter((item): item is Record<string, unknown> => item !== undefined)
      .map((item) => ({ id: readNumber(item, 'id', 0), name: readString(item, 'name') ?? '' }));
  };

  /** 读取调用栈 */
  const stackTrace = async (
    threadId: number,
    startFrame?: number,
    levels?: number,
  ): Promise<readonly DapStackFrame[]> => {
    assertUsable();
    const args: Record<string, unknown> = { threadId };
    if (startFrame !== undefined) args.startFrame = startFrame;
    if (levels !== undefined) args.levels = levels;
    const response = await requester.request('stackTrace', args);
    const raw = response.body?.stackFrames;
    if (!Array.isArray(raw)) return [];
    return raw
      .map((item) => readRecord(item))
      .filter((item): item is Record<string, unknown> => item !== undefined)
      .map((item) => {
        const source = readRecord(item.source);
        return {
          id: readNumber(item, 'id', 0),
          name: readString(item, 'name') ?? '',
          sourcePath: readString(source, 'path'),
          line: readNumber(item, 'line', 0),
          column: readNumber(item, 'column', 0),
        };
      });
  };

  /** 继续执行 */
  const continueExecution = async (threadId: number): Promise<void> => {
    assertUsable();
    await requester.request('continue', { threadId });
  };

  /** 终止会话 */
  const terminate = async (): Promise<void> => {
    if (current === 'terminated') return;
    if (current !== 'inactive') {
      try {
        await requester.request('disconnect', { terminateDebuggee: false });
      } catch {
        // 断开失败不阻断会话终止
      }
    }
    current = 'terminated';
    breakpoints.clear();
  };

  return {
    state: () => current,
    capabilities: () => ({ ...capabilitySet }),
    initialize,
    configurationDone,
    setBreakpoints,
    breakpointsFor,
    threads,
    stackTrace,
    continueExecution,
    terminate,
  };
}
