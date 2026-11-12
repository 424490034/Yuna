// info 客户端终端委托：处理 ACP 反向 RPC terminal/create|output|wait_for_exit|kill|release
// info 维护终端句柄注册表，缓存输出并回传退出状态（越界/未知 id 明确报错）
// info 输出按字节上限从前截断（字符边界）；终端 id 跨注册表全局递增，防重建后复用旧 id

// info 终端创建参数
export interface TerminalCreateParams {
  // info 命令
  command: string;
  // info 参数
  args?: string[];
  // info 工作目录
  cwd?: string;
  // info 环境变量
  env?: Record<string, string>;
  // info 保留输出上限（字节；缺省 1MB）
  outputByteLimit?: number;
}

// info 终端退出状态
export interface TerminalExit {
  // info 退出码（信号终止时为 null）
  exitCode: number | null;
  // info 是否信号终止（强杀）
  signaled: boolean;
}

// info 底层终端进程（由宿主终端桥接实现）
export interface TerminalProcess {
  // info 输出回调
  onOutput: (chunk: string) => void;
  // info 退出回调
  onExit: (exit: TerminalExit) => void;
  // info 写入 stdin（可选）
  write?: (data: string) => void;
  // info 强杀
  kill: () => void;
}

// info 终端委托依赖
export interface TerminalDelegateDeps {
  // info 生成底层终端进程
  spawn: (params: TerminalCreateParams) => TerminalProcess;
}

// info 输出快照
export interface TerminalOutputSnapshot {
  // info 累积输出
  output: string;
  // info 是否因超限截断
  truncated: boolean;
  // info 退出状态（已退出时存在）
  exitStatus?: TerminalExit;
}

// info 缺省保留输出上限（字节）
export const DEFAULT_OUTPUT_BYTE_LIMIT = 1024 * 1024;

// info 终端 id 全局计数（跨注册表递增：重建后不复用旧 id，防前端卡片 id 撞车）
let NEXT_TERMINAL_SEQ = 0;

// info 单字符 UTF-8 字节数（按码点）
function utf8CharSize(codePoint: number): number {
  if (codePoint > 0xffff) {
    return 4;
  }
  if (codePoint > 0x7ff) {
    return 3;
  }
  if (codePoint > 0x7f) {
    return 2;
  }
  return 1;
}

// info 输出缓冲
interface OutputBuffer {
  // info 累积文本
  data: string;
  // info 是否截断
  truncated: boolean;
  // info 保留上限（字节）
  limit: number;
}

// info 追加输出并按字节上限从前截断（截断点落在字符边界）
function pushOutput(buffer: OutputBuffer, chunk: string): void {
  buffer.data += chunk;
  const bytes = Buffer.byteLength(buffer.data, 'utf8');
  if (bytes <= buffer.limit) {
    return;
  }
  const cut = bytes - buffer.limit;
  let idx = 0;
  let acc = 0;
  while (idx < buffer.data.length && acc < cut) {
    const codePoint = buffer.data.codePointAt(idx) ?? 0;
    acc += utf8CharSize(codePoint);
    idx += codePoint > 0xffff ? 2 : 1;
  }
  buffer.data = buffer.data.slice(idx);
  buffer.truncated = true;
}

// info 注册表条目
interface TerminalEntry {
  // info 进程句柄
  proc: TerminalProcess;
  // info 输出缓冲
  buffer: OutputBuffer;
  // info 退出状态（已退出时存在）
  exitStatus: TerminalExit | null;
  // info 等待者（支持多等待者）
  waiters: ((exit: TerminalExit) => void)[];
  // info 是否已请求强杀（用于标记 signaled）
  killed: boolean;
}

// info 终端委托错误
export class TerminalDelegateError extends Error {
  // info 错误码（not_found 表示未知终端 id）
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

// info 终端委托注册表
export class TerminalDelegate {
  // info 依赖
  private readonly deps: TerminalDelegateDeps;

  // info 注册表
  private readonly terminals = new Map<string, TerminalEntry>();

  constructor(deps: TerminalDelegateDeps) {
    this.deps = deps;
  }

  // info 创建终端并返回 id
  create(params: TerminalCreateParams): string {
    const id = `acp-term-${++NEXT_TERMINAL_SEQ}`;
    const entry: TerminalEntry = {
      proc: null as unknown as TerminalProcess,
      buffer: {
        data: '',
        truncated: false,
        limit: Math.max(1, params.outputByteLimit ?? DEFAULT_OUTPUT_BYTE_LIMIT),
      },
      exitStatus: null,
      waiters: [],
      killed: false,
    };
    const proc = this.deps.spawn(params);
    entry.proc = proc;
    proc.onOutput = (chunk: string) => pushOutput(entry.buffer, chunk);
    proc.onExit = (exit: TerminalExit) => {
      entry.exitStatus = { exitCode: exit.exitCode, signaled: entry.killed || exit.signaled };
      const waiters = entry.waiters;
      entry.waiters = [];
      for (const resolve of waiters) {
        resolve(entry.exitStatus);
      }
    };
    this.terminals.set(id, entry);
    return id;
  }

  // info 取输出快照
  output(id: string): TerminalOutputSnapshot {
    const entry = this.require(id);
    const snapshot: TerminalOutputSnapshot = { output: entry.buffer.data, truncated: entry.buffer.truncated };
    if (entry.exitStatus) {
      snapshot.exitStatus = entry.exitStatus;
    }
    return snapshot;
  }

  // info 等待退出（支持多等待者）
  // info 可选超时：长驻/交互式命令永不退出时按 timeout 收敛，避免 CLI 回合永久挂死
  wait(id: string, timeoutMs?: number): Promise<TerminalExit> {
    const entry = this.require(id);
    if (entry.exitStatus) {
      return Promise.resolve(entry.exitStatus);
    }
    return new Promise<TerminalExit>((resolve, reject) => {
      let timer: NodeJS.Timeout | null = null;
      const onExit = (exit: TerminalExit): void => {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        resolve(exit);
      };
      entry.waiters.push(onExit);
      if (timeoutMs !== undefined && timeoutMs > 0) {
        timer = setTimeout(() => {
          entry.waiters = entry.waiters.filter((waiter) => waiter !== onExit);
          reject(new TerminalDelegateError('timeout', `terminal wait timeout after ${timeoutMs}ms: ${id}`));
        }, timeoutMs);
        timer.unref?.();
      }
    });
  }

  // info 强杀（标记 signaled，终端仍可查询至 release）
  kill(id: string): void {
    const entry = this.require(id);
    entry.killed = true;
    entry.proc.kill();
  }

  // info 释放（注销）
  release(id: string): void {
    this.terminals.delete(id);
  }

  // info 取条目（未知 id 抛 not_found）
  private require(id: string): TerminalEntry {
    const entry = this.terminals.get(id);
    if (!entry) {
      throw new TerminalDelegateError('not_found', `unknown terminal: ${id}`);
    }
    return entry;
  }
}
