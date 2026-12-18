// info IDE worker 客户端共享类型与子进程环境构造（供 IdeToolWorkerClient 与代理工具层引用）

import type { SpawnOptions } from 'node:child_process';

import type { BrowserInvocationPreferences } from '../../../../../shared/ide/capabilitySettings';

import {
  ENGINE_PROCESS_MARKER_KEY,
  ENGINE_RUNTIME_KEY,
  applyEngineProcessEnv,
} from '../../../aiRuntime/securityCore/processEnvContract';
import type { IdeToolRpcErrorCode, IdeToolName } from './protocol';

/** IDE worker 子进程最小行为面（便于 jest 注入 mock，屏蔽 ChildProcess 完整类型） */
export interface IdeToolWorkerProcess {
  /** stdout 数据订阅（JSONL RPC 下行） */
  stdout: { on(event: 'data', listener: (chunk: Buffer | string) => void): void };
  /** stderr 数据订阅（诊断输出，环形缓冲留存尾部） */
  stderr: { on(event: 'data', listener: (chunk: Buffer | string) => void): void };
  /** stdin 写入（JSONL RPC 上行） */
  stdin: { write(chunk: string): void };
  /** 终止子进程 */
  kill(signal?: string): boolean;
  /** 进程退出事件 */
  on(event: 'exit', listener: (code: number | null, signal: string | null) => void): void;
  /** spawn 失败事件 */
  on(event: 'error', listener: (error: Error) => void): void;
}

/** spawn 注入签名（默认 node child_process.spawn，测试注入 mock） */
export type IdeToolSpawnImpl = (command: string, args: string[], options: SpawnOptions) => IdeToolWorkerProcess;

/** RPC 错误：code 对应协议错误码；recoverable=true 表示重启/重试可能成功 */
export class IdeToolRpcError extends Error {
  /** 协议错误码 */
  readonly code: IdeToolRpcErrorCode;
  /** 是否可恢复（重启 worker / 重试可能成功） */
  readonly recoverable: boolean;

  constructor(code: IdeToolRpcErrorCode, message: string, recoverable: boolean) {
    super(message);
    this.name = 'IdeToolRpcError';
    this.code = code;
    this.recoverable = recoverable;
  }
}

/** 客户端构造选项（测试可注入 bun 路径 / worker 入口 / spawn 实现） */
export interface IdeToolWorkerClientOptions {
  /** bun 执行器解析器（默认 resolveDshBunRuntime） */
  bunResolver?: () => Promise<string>;
  /** worker 入口路径（默认 resolveIdeToolWorkerEntry） */
  workerEntry?: string;
  /** spawn 实现（默认 node child_process.spawn） */
  spawnImpl?: IdeToolSpawnImpl;
  /** ready 握手超时（毫秒，默认 30s） */
  readyTimeoutMs?: number;
  /** 默认请求超时（毫秒，默认 60s，call.timeoutMs 可覆盖） */
  defaultCallTimeoutMs?: number;
  /** 主进程侧会话 LRU 上限（默认 32，淘汰最旧会话时发送 dispose） */
  sessionLimit?: number;
  /** 诊断日志回调（log 帧 / 协议异常） */
  onLog?: (level: 'debug' | 'info' | 'warn' | 'error', message: string) => void;
  /** 内核 LSP 会话设置 overrides（启动时经 env 注入 worker；缺省保持上游默认值） */
  lspOverrides?: Readonly<Record<string, unknown>>;
  /** 用户数据目录（relay 扩展自更新等持久化路径；缺省不注入） */
  userDataDir?: string;
}

/** 单次工具调用入参 */
export interface IdeToolCallInput {
  /** 会话键（同键复用 IDE ToolSession/工具实例，跨键隔离） */
  sessionKey: string;
  /** 工作目录（worker 会话绑定） */
  cwd: string;
  /** IDE 白名单工具名 */
  tool: IdeToolName;
  /** 工具参数（原样透传给 IDE） */
  params: unknown;
  /** 活跃模型名（IDE classifyModel 分档挂点） */
  model?: string;
  /** 旧版外置浏览器登录态策略 */
  browserMode?: 'auto' | 'dedicated';
  /** 本次调用的实时浏览器偏好快照 */
  browserPreferences?: BrowserInvocationPreferences;
  /** 本次调用强制跳过外置与 CUA，直接走内置浏览器 */
  forceBuiltinBrowser?: boolean;
  /** 本请求超时（毫秒，覆盖默认值） */
  timeoutMs?: number;
  /** 外部中止信号（触发 cancel 帧并立即拒绝） */
  signal?: AbortSignal;
  /** 流式增量回调（update 帧透传） */
  onUpdate?: (partial: unknown) => void;
}

/** worker 子进程允许继承的最小 env 键清单（与 DSH 约定保持一致，防宿主污染变量） */
export const IDE_TOOL_WORKER_ENV_KEYS = [
  'PATH',
  'SYSTEMROOT',
  'COMSPEC',
  'TEMP',
  'TMP',
  'USERPROFILE',
  'APPDATA',
  'LOCALAPPDATA',
  'HOME',
  /** 内核 LSP 会话设置（JSON 扁平形状，worker 启动时解析注入） */
  'YUNA_LSP_OVERRIDES',
  /** 用户数据目录（relay 扩展自更新等持久化路径） */
  'YUNA_USER_DATA_DIR',
  /** 引擎进程身份标记（显式写入，用于子进程识别） */
  ENGINE_PROCESS_MARKER_KEY,
  /** 引擎运行时选择（显式写入，用于 bun shim 读取） */
  ENGINE_RUNTIME_KEY,
] as const;

/** 构造 worker 子进程最小 env（仅 OS 基础变量 + 内核 LSP overrides，存在才透传） */
export function buildWorkerEnv(
  lspOverrides?: Readonly<Record<string, unknown>>,
  userDataDir?: string,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const key of IDE_TOOL_WORKER_ENV_KEYS) {
    const value = process.env[key];
    if (value !== undefined) env[key] = value;
  }
  if (lspOverrides) {
    env.YUNA_LSP_OVERRIDES = JSON.stringify(lspOverrides);
  }
  // info 用户数据目录由主进程显式透传：worker 内无法调用 electron app.getPath
  if (userDataDir) {
    env.YUNA_USER_DATA_DIR = userDataDir;
  }
  // info 写入业务中立的引擎进程标记，worker 与后续子进程可据此识别同族
  applyEngineProcessEnv(env);
  return env;
}
