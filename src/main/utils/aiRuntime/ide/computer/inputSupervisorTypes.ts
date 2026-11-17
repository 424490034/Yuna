// info 输入 worker 监督器公共类型：进程最小面、状态快照与默认预算
// info 独立成文件避免监督器与传输层循环依赖

/** 输入 worker 进程状态 */
export type InputWorkerState =
  | 'idle'
  | 'starting'
  | 'ready'
  | 'escape-stopped'
  | 'stopping'
  | 'stopped'
  | 'crashed';

/** 可注入的 worker 进程最小面（生产为 PowerShell 子进程，测试可注入替身） */
export interface InputWorkerProcess {
  readonly pid: number | undefined;
  write(chunk: string): void;
  endInput(): void;
  onStdout(handler: (chunk: string) => void): void;
  onStderr(handler: (chunk: string) => void): void;
  onExit(handler: (code: number | null) => void): void;
  kill(): boolean;
}

/** worker 进程工厂 */
export type InputWorkerSpawn = () => InputWorkerProcess;

/** 监督器选项 */
export interface InputSupervisorOptions {
  /** 进程工厂 */
  spawn: InputWorkerSpawn;
  /** 进程树强制终止（Windows 需 taskkill /T /F） */
  killTree?: (pid: number | undefined) => Promise<void>;
  /** 单次动作超时（毫秒） */
  requestTimeoutMs?: number;
  /** 优雅停止等待（毫秒） */
  stopTimeoutMs?: number;
  /** 崩溃后最大重启次数 */
  maxRestarts?: number;
}

/** 监督器状态快照 */
export interface InputSupervisorStatus {
  state: InputWorkerState;
  escapeStopped: boolean;
  restarts: number;
  pid: number | undefined;
}

/** 默认动作超时 */
export const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;

/** 默认停止等待 */
export const DEFAULT_STOP_TIMEOUT_MS = 3_000;

/** 默认最大重启次数 */
export const DEFAULT_MAX_RESTARTS = 3;
