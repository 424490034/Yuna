// info omp worker JSONL RPC 协议（主进程与 Bun worker 共用，纯 TS 无外部依赖）
// info 帧格式：每行一个 JSON 对象（JSON.stringify 保证值内无裸换行），\n 分隔，容忍 \r\n
// info 与方案 docs/oh-my-pi-tool-integration-plan.md 4.3 的差异：init 帧并入 worker 启动即发的 ready 帧

/** omp 工具白名单（Phase 1 五件套 + Phase 2 扩展 ast_grep/bash，与 omp BUILTIN_TOOLS 保持一致） */
export const OMP_TOOL_NAMES = [
  'read',
  'write',
  'edit',
  'grep',
  'glob',
  'ast_grep',
  'bash',
] as const;

export type OmpToolName = (typeof OMP_TOOL_NAMES)[number];

/** RPC 错误码；recoverable=true 表示重启/重试/降级 legacy 可能成功，false 表示工具级真实失败 */
export type OmpRpcErrorCode =
  | 'NOT_READY' // worker 未就绪（ready 帧未到）
  | 'TIMEOUT' // 请求超时
  | 'CANCELLED' // 请求已被中止
  | 'CRASHED' // worker 进程退出
  | 'PROTOCOL' // 协议异常（损坏帧/未知帧）
  | 'UNKNOWN_TOOL' // 工具名不在白名单
  | 'TOOL_ERROR'; // 工具执行抛错（对模型即真实结果）

// info 主进程 → worker：单工具调用
export type OmpCallFrame = {
  op: 'call';
  id: number;
  sessionKey: string;
  cwd: string;
  model?: string;
  tool: OmpToolName;
  params: unknown;
  timeoutMs?: number;
};

// info 主进程 → worker：取工具动态描述（edit 按模型分档）
export type OmpDescribeFrame = {
  op: 'describe';
  id: number;
  model?: string;
  tool: OmpToolName;
};

// info 主进程 → worker：会话结束清理（EditStore/快照释放）
export type OmpDisposeFrame = { op: 'dispose'; id: number; sessionKey: string };

// info 主进程 → worker：中止进行中的调用（无应答帧，尽力而为）
export type OmpCancelFrame = { op: 'cancel'; targetId: number };

// info 主进程 → worker：存活探测
export type OmpPingFrame = { op: 'ping'; id: number };

export type OmpMainToWorkerFrame =
  | OmpCallFrame
  | OmpDescribeFrame
  | OmpDisposeFrame
  | OmpCancelFrame
  | OmpPingFrame;

// info worker → 主进程：启动握手（版本 + 工具清单）
export type OmpReadyFrame = {
  type: 'ready';
  ompVersion: string;
  tools: readonly string[];
};

// info worker → 主进程：请求成功应答
export type OmpOkFrame = { type: 'ok'; id: number; result: unknown };

// info worker → 主进程：流式增量（grep 计数 / edit diff 预览等）
export type OmpUpdateFrame = { type: 'update'; id: number; partial: unknown };

// info worker → 主进程：请求失败应答
export type OmpErrorFrame = {
  type: 'error';
  id: number;
  code: OmpRpcErrorCode;
  message: string;
  recoverable: boolean;
};

// info worker → 主进程：诊断日志
export type OmpLogFrame = {
  type: 'log';
  level: 'debug' | 'info' | 'warn' | 'error';
  message: string;
};

export type OmpWorkerToMainFrame =
  OmpReadyFrame | OmpOkFrame | OmpUpdateFrame | OmpErrorFrame | OmpLogFrame;

/** 判定值是否为 omp 白名单工具名 */
export function isOmpToolName(value: unknown): value is OmpToolName {
  return (
    typeof value === 'string' &&
    (OMP_TOOL_NAMES as readonly string[]).includes(value)
  );
}

/** 判定解析结果是否为合法 worker → 主进程帧（按 type 判别，字段最小校验） */
export function isWorkerToMainFrame(
  value: unknown,
): value is OmpWorkerToMainFrame {
  if (typeof value !== 'object' || value === null) return false;
  const frame = value as Record<string, unknown>;
  switch (frame.type) {
    case 'ready':
      return typeof frame.ompVersion === 'string' && Array.isArray(frame.tools);
    case 'ok':
    case 'update':
      return typeof frame.id === 'number';
    case 'error':
      return (
        typeof frame.id === 'number' &&
        typeof frame.code === 'string' &&
        typeof frame.message === 'string'
      );
    case 'log':
      return typeof frame.message === 'string';
    default:
      return false;
  }
}

/** 判定解析结果是否为合法主进程 → worker 帧（按 op 判别，字段最小校验） */
export function isMainToWorkerFrame(
  value: unknown,
): value is OmpMainToWorkerFrame {
  if (typeof value !== 'object' || value === null) return false;
  const frame = value as Record<string, unknown>;
  switch (frame.op) {
    case 'call':
      return (
        typeof frame.id === 'number' &&
        typeof frame.sessionKey === 'string' &&
        typeof frame.cwd === 'string' &&
        isOmpToolName(frame.tool)
      );
    case 'describe':
      return typeof frame.id === 'number' && isOmpToolName(frame.tool);
    case 'dispose':
      return (
        typeof frame.id === 'number' && typeof frame.sessionKey === 'string'
      );
    case 'cancel':
      return typeof frame.targetId === 'number';
    case 'ping':
      return typeof frame.id === 'number';
    default:
      return false;
  }
}

/** 单帧字符数上限（防异常数据撑爆缓冲；grep 万级命中 / MB 级读取远低于此） */
export const OMP_MAX_FRAME_CHARS = 64 * 1024 * 1024;

/** 序列化一帧为 JSONL 行（含结尾换行）；超上限抛错（fail-loud） */
export function encodeOmpFrame(frame: object): string {
  const line = JSON.stringify(frame);
  if (line.length > OMP_MAX_FRAME_CHARS) {
    throw new Error(`omp RPC 帧超限: ${line.length} > ${OMP_MAX_FRAME_CHARS}`);
  }
  return `${line}\n`;
}

/** JSONL 帧解析器：处理粘包/半包，损坏行跳过并回调（不中断后续解析） */
export class OmpJsonlParser<T> {
  /** 行缓冲残片 */
  private buffer = '';

  constructor(
    private readonly onCorrupt?: (reason: string, line: string) => void,
  ) {}

  /** 推送一段文本，返回其中完整帧列表 */
  push(chunk: string): T[] {
    this.buffer += chunk;
    // info 无换行的残片超过上限视为异常数据，清空防内存膨胀
    if (
      !this.buffer.includes('\n') &&
      this.buffer.length > OMP_MAX_FRAME_CHARS
    ) {
      this.onCorrupt?.('帧超过大小上限', '');
      this.buffer = '';
      return [];
    }
    const frames: T[] = [];
    let cursor = 0;
    // info 逐行消费缓冲，直到找不到更多换行
    for (
      let newlineIndex = this.buffer.indexOf('\n', cursor);
      newlineIndex !== -1;
      newlineIndex = this.buffer.indexOf('\n', cursor)
    ) {
      const rawLine = this.buffer.slice(cursor, newlineIndex);
      cursor = newlineIndex + 1;
      const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
      if (line.trim() === '') continue;
      try {
        const parsed: unknown = JSON.parse(line);
        if (typeof parsed !== 'object' || parsed === null)
          throw new Error('帧不是对象');
        frames.push(parsed as T);
      } catch (error) {
        this.onCorrupt?.(
          error instanceof Error ? error.message : String(error),
          line,
        );
      }
    }
    this.buffer = this.buffer.slice(cursor);
    return frames;
  }

  /** 清空残留残片（按损坏处理），返回残留中的完整帧（恒为空，语义占位便于调用侧统一收口） */
  flush(): T[] {
    if (this.buffer.trim() !== '') {
      this.onCorrupt?.('流结束仍有未完成帧', this.buffer);
    }
    this.buffer = '';
    return [];
  }
}
