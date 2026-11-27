/**
 * processEnvContract — 子进程身份标记与会话环境契约（业务中立命名）。
 *
 * 标记用于把 worker、eval 解释器与 bash 子进程识别为同一引擎进程族，供启动守护
 * 与后台进程收割读取；名称是对外契约，全部使用业务名称，不携带任何内部引擎标识。
 */

/** 引擎进程身份标记键 */
export const ENGINE_PROCESS_MARKER_KEY = 'YUNA_ENGINE';

/** 引擎进程身份标记值（写入与读取共用，保证一致） */
export const ENGINE_PROCESS_MARKER_VALUE = '1';

/** 引擎运行时选择键（bun shim 与拉起守护读取该值决定运行时） */
export const ENGINE_RUNTIME_KEY = 'YUNA_ENGINE_RUNTIME';

/** 运行时标识：捆绑 bun（worker 与 bash 子进程） */
export const ENGINE_RUNTIME_BUN = 'bun';

/** 运行时标识：Python 解释器（eval 子进程） */
export const ENGINE_RUNTIME_PYTHON = 'python';

/** bash 会话标识键（同一会话内的全部子进程继承同一值） */
export const BASH_SESSION_KEY = 'YUNA_BASH_SESSION';

/** 引擎进程环境写入选项 */
export interface EngineProcessEnvOptions {
  /** 运行时标识（缺省捆绑 bun） */
  runtime?: string;
  /** bash 会话标识（缺省不改写已有值） */
  sessionId?: string;
}

/**
 * 写入引擎进程标记，并按需补写运行时与 bash 会话标识。
 * @param env 目标环境（就地写入并返回，便于链式构造）
 * @param options 运行时与会话标识
 * @returns 写入后的同一环境对象
 */
export function applyEngineProcessEnv(
  env: NodeJS.ProcessEnv,
  options: EngineProcessEnvOptions = {},
): NodeJS.ProcessEnv {
  env[ENGINE_PROCESS_MARKER_KEY] = ENGINE_PROCESS_MARKER_VALUE;
  env[ENGINE_RUNTIME_KEY] = options.runtime ?? ENGINE_RUNTIME_BUN;
  if (options.sessionId) {
    env[BASH_SESSION_KEY] = options.sessionId;
  }
  return env;
}

/**
 * 读取引擎进程标记，与写入值严格比较。
 * @param env 待检查环境
 * @returns 是否为引擎进程族
 */
export function readEngineProcessMarker(env: NodeJS.ProcessEnv): boolean {
  return env[ENGINE_PROCESS_MARKER_KEY] === ENGINE_PROCESS_MARKER_VALUE;
}

/**
 * 读取 bash 会话标识；缺失或空串返回 undefined。
 * @param env 待读取环境
 * @returns 会话标识
 */
export function readBashSessionId(env: NodeJS.ProcessEnv): string | undefined {
  const value = env[BASH_SESSION_KEY];
  return value ? value : undefined;
}
