/**
 * llmTransportCore — LLM 传输可靠性纯核心（洋葱圈 Core 层）
 * 参考 Yuna llmTransportRetry/streamTimeouts：
 * 1. 传输层可重试错误判定 + 指数退避重试（仅建连阶段；流开始后不重试）
 * 2. 流式空闲 watchdog + 单轮硬超时轮级墙钟（缺省 1 小时，0 显式关闭）
 */

// info 重试决策纯核心（错误细分分类 + 差异化退避）
import { decideTransportRetry } from './llmErrorClassifyCore';
import { TRANSPORT_RETRY_MAX_RETRIES } from './transportRetryPolicyCore';
import { AiRuntimeError } from './types';
// info Chromium/Electron 网络栈瞬态错误码（net::ERR_* 形态，与 errno 同口径）
// info 家族兜底：白名单瞬态码 + 未收录码排除确定性码后默认瞬态
import { isChromiumTransientNetError } from './networkErrorCopy';
// info 首事件预算缺省下限（与流看门狗同口径单一事实源）
import { DEFAULT_FIRST_EVENT_TIMEOUT_MS } from './streamIdleIteratorCore';
import {
  LOCAL_LLM_DEFAULT_READINESS_TIMEOUT_MS,
  LOCAL_LLM_MODEL_ADDRESS_PREFIX,
} from '../../../../shared/localLlm/contracts';

/** 缺省最大尝试次数：首次请求 + 5 次步级重试；环境变量可覆盖（≤16） */
export function parseTransportMaxAttempts(): number {
  const n = parseInt(process.env.YUNA_LLM_TRANSPORT_MAX_ATTEMPTS || '', 10);
  if (Number.isFinite(n) && n >= 1) {
    return Math.min(16, n);
  }
  return TRANSPORT_RETRY_MAX_RETRIES + 1;
}

/**
 * 判定是否中止类错误（鸭子类型：Node 下 DOMException 不保证是 Error 子类）
 * 中止 = 用户主动取消或本地看门狗终止，重试无意义且违背中止语义
 */
export function isAbortLikeError(e: unknown): boolean {
  return (e as { name?: unknown } | null | undefined)?.name === 'AbortError';
}

/**
 * 判定请求体是否可重放（失败重试时以同一形态重发）：
 * 字符串/缓冲/表单等静态形态 fetch 不消费原值，可原样重发；
 * ReadableStream 仅能消费一次，重放必然二次失败并掩盖原始错误 → 不可重放。
 */
export function isReplayableRequestBody(body: RequestInit['body']): boolean {
  if (body === undefined || body === null) {
    return true;
  }
  if (typeof body === 'string') {
    return true;
  }
  if (body instanceof URLSearchParams || body instanceof FormData || body instanceof Blob) {
    return true;
  }
  if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) {
    return true;
  }
  return false;
}

/**
 * 判定是否传输层可重试错误（连接/超时/5xx/429）
 * 用户主动中止（AbortError）不可重试
 * 兼容两类状态字段：SDK APICallError 的 status 与本项目 AiRuntimeError 的 statusCode；
 * 并匹配 OpenAI 兼容网关常见的连接类错误文案（llmTransportRetry 分类）
 */
export function isRetryableTransportError(e: unknown): boolean {
  if (isAbortLikeError(e)) {
    return false;
  }
  const msg = e instanceof Error ? e.message : String(e);
  if (
    /ECONNRESET|ETIMEDOUT|ECONNREFUSED|EAI_AGAIN|ENOTFOUND|fetch failed|NetworkError|socket|premature close|Connection error|Request timed out|timeout/i.test(
      msg,
    ) ||
    isChromiumTransientNetError(msg)
  ) {
    return true;
  }
  const status =
    e instanceof Error
      ? (e as { status?: unknown; statusCode?: unknown }).status ??
        (e as { statusCode?: unknown }).statusCode
      : undefined;
  if (typeof status !== 'number') {
    return false;
  }
  return [408, 409, 429].includes(status) || (status >= 500 && status <= 599);
}

/** 可中止的 sleep（abort 时抛 AbortError） */
function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const onResolve = (): void => {
      clearTimeout(id);
      signal?.removeEventListener('abort', onAbort);
      resolve();
    };
    const onAbort = (): void => {
      clearTimeout(id);
      signal?.removeEventListener('abort', onAbort);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    const id = setTimeout(onResolve, ms);
  });
}

/**
 * 传输层重试包装（步级退避 + 抖动；缺省 6 次尝试）
 * 仅在「建立连接/拿到流」阶段调用；流已开始读取后勿再包装（避免重复生成）
 */
export async function withLlmTransportRetry<T>(
  op: () => Promise<T>,
  opts: { signal?: AbortSignal; maxAttempts?: number } = {},
): Promise<T> {
  const maxAttempts = opts.maxAttempts ?? parseTransportMaxAttempts();
  let last: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (opts.signal?.aborted) {
      throw opts.signal.reason instanceof Error
        ? opts.signal.reason
        : new DOMException('Aborted', 'AbortError');
    }
    try {
      return await op();
    } catch (e) {
      last = e;
      if (opts.signal?.aborted) {
        throw e;
      }
      // info 重试决策收口：错误细分分类决定「是否重试 + 等多久」（额度/认证类快速失败不空转）
      const decision = decideTransportRetry(e, attempt);
      if (!decision.retryable) {
        throw e;
      }
      if (attempt === maxAttempts - 1) {
        // info 传输重试耗尽：抛带 detail token 的可重试错误，禁止同模型重放但允许回退链
        throw new AiRuntimeError(
          'transport_retry_exhausted',
          e instanceof Error ? e.message : String(e),
          'transport_retry_exhausted',
          true,
          undefined,
          undefined,
          e,
        );
      }
      try {
        await sleep(decision.delayMs, opts.signal);
      } catch {
        throw e;
      }
    }
  }
  throw last;
}

/** 宽松 fetch 形态（兼容 AI SDK FetchFunction 与全局 fetch） */
type FetchLike = (
  url: string | URL | globalThis.Request,
  init?: RequestInit,
) => Promise<Response>;

/**
 * 连接层响应头超时缺省上限（60s）：
 * 仅用于「发起请求 → 响应头返回」窗口，防网关零字节挂死长期占用；
 * fetch resolve 后立即解除，不影响流式正文读取；等待超过 30s 发出慢响应告警不中止。
 * 60s 覆盖正常 slow-thinking 首包等待，同时可在 ~60-70s 网关静默内触发重试。
 */
export const DEFAULT_CONNECTION_TIMEOUT_MS = 60_000;

/** 响应头慢等待告警阈值（毫秒，仅告警不中止） */
export const HEADERS_SLOW_WARN_MS = 30_000;

/**
 * 解析连接层响应头超时上限：env YUNA_LLM_CONNECT_TIMEOUT_MS 显式覆盖
 * （0/负数 = 关闭连接层上限，沿用请求级预算）；未配置回落 60s。
 */
export function resolveConnectionTimeoutMs(): number {
  const raw = process.env.YUNA_LLM_CONNECT_TIMEOUT_MS;
  if (raw === undefined) {
    return DEFAULT_CONNECTION_TIMEOUT_MS;
  }
  const parsed = Number(raw);
  if (Number.isFinite(parsed) && parsed >= 0) {
    return parsed;
  }
  return DEFAULT_CONNECTION_TIMEOUT_MS;
}

/**
 * 解析请求级首包超时（覆盖「发起请求 → 响应头返回」阶段）：
 * env YUNA_API_TIMEOUT_MS（部署级显式覆盖，最高）> env YUNA_AGENT_STREAM_FIRST_CHUNK_MS
 * （正值同口径收窄；0 只关闭流首包看门狗，不关闭本预算）> 首事件预算基线
 * （300s 下限与空闲预算取大）。
 * info 未显式配置时再套连接层上限（60s，YUNA_LLM_CONNECT_TIMEOUT_MS 可覆盖/关闭）：
 * info 首包等待属于「零字节挂死」同链路阶段，连接层上限把响应头黑洞的最长占用压到 60s；
 * info 显式配置（YUNA_API_TIMEOUT_MS / 正值 FIRST_CHUNK_MS）原样尊重，不再被上限收窄；
 * info 0/非法值不产生裸奔：请求级预算独立兜底，连接层上限兜底最坏挂死窗口
 */
export function resolveHeadersTimeoutMs(): number {
  const apiTimeout = toPositiveMs(process.env.YUNA_API_TIMEOUT_MS);
  if (apiTimeout !== undefined) {
    return apiTimeout;
  }
  const firstChunkRaw = process.env.YUNA_AGENT_STREAM_FIRST_CHUNK_MS;
  if (firstChunkRaw !== undefined) {
    const parsed = parseInt(firstChunkRaw, 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      // info 显式收窄首包预算：尊重用户设置，连接层上限不覆盖显式值
      return parsed;
    }
    // info 0/负值显式关闭的是流首包看门狗；请求级首包超时独立推导，仍按缺省预算兜底
  }
  const base = Math.max(DEFAULT_FIRST_EVENT_TIMEOUT_MS, resolveStreamTimeoutConfig().idleMs);
  const connectionBound = resolveConnectionTimeoutMs();
  return connectionBound > 0 ? Math.min(base, connectionBound) : base;
}

/**
 * 本地 LLM 模型地址的首包预算：不能被普通上游的 60s 连接层上限截断。
 * 本地模型可能处于 300s 冷启动/长提示词预填充阶段，至少给到就绪阈值加 60s 余量。
 */
export function resolveLocalLlmHeadersTimeoutMs(modelId: string | undefined): number | undefined {
  if (typeof modelId !== 'string' || !modelId.startsWith(LOCAL_LLM_MODEL_ADDRESS_PREFIX)) {
    return undefined;
  }
  return Math.max(
    resolveHeadersTimeoutMs(),
    LOCAL_LLM_DEFAULT_READINESS_TIMEOUT_MS + 60_000,
  );
}

/**
 * fetch 响应头超时包装：仅覆盖「发起请求 → 响应头到达」窗口，fetch resolve 后立即解除，
 * body 流读取不受影响（SDK client timeout 语义）；预算解析层恒为正值（0 不产生裸奔），
 * ≤0 防御分支仅兜底直通。
 * 超时错误消息含 timeout 关键词 → 命中 isRetryableTransportError 与 classifyStreamError 可重试分类；
 * 外部 signal 中止时保持原始 AbortError 语义（不误报超时）
 */
export async function fetchWithHeadersTimeout(
  fetchFn: FetchLike,
  url: string | URL | globalThis.Request,
  init: RequestInit,
  onSlowHeaders?: (elapsedMs: number) => void,
  timeoutMsOverride?: number,
): Promise<Response> {
  const timeoutMs = timeoutMsOverride ?? resolveHeadersTimeoutMs();
  if (!(timeoutMs > 0)) {
    return fetchFn(url, init);
  }
  const headersAc = new AbortController();
  const timer = setTimeout(() => {
    headersAc.abort(new Error(`LLM response headers timeout after ${timeoutMs}ms`));
  }, timeoutMs);
  // info N10: unref 防止定时器阻止进程退出
  timer.unref?.();
  // info 慢响应告警：超过阈值仅提示不中止，便于定位网关长静默
  let slowTimer: ReturnType<typeof setTimeout> | null = null;
  if (timeoutMs > HEADERS_SLOW_WARN_MS && onSlowHeaders) {
    slowTimer = setTimeout(() => {
      try {
        onSlowHeaders(HEADERS_SLOW_WARN_MS);
      } catch {
        /* 告警回调异常不影响请求 */
      }
    }, HEADERS_SLOW_WARN_MS);
    slowTimer.unref?.();
  }
  const outer = init.signal ?? undefined;
  // info 组合外部中止信号与响应头超时信号（任一触发即中止请求）
  const combined = outer ? AbortSignal.any([outer, headersAc.signal]) : headersAc.signal;
  try {
    return await fetchFn(url, { ...init, signal: combined });
  } catch (err) {
    // info 仅当超时信号触发且外部 signal 未中止时才转译为超时错误（避免掩盖用户中止）
    if (headersAc.signal.aborted && !outer?.aborted) {
      throw new Error(`LLM response headers timeout after ${timeoutMs}ms`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (slowTimer !== null) {
      clearTimeout(slowTimer);
    }
  }
}

/** 流超时配置（毫秒） */
export type StreamTimeoutConfig = {
  /** 无新 chunk 空闲超时（默认 15 分钟；大工具 JSON 可能长时间无 SSE） */
  idleMs: number;
  /** 是否启用空闲 watchdog */
  idleWatchdogEnabled: boolean;
  /** 单轮硬超时（缺省 4h 轮级墙钟；0 显式关闭，>0 才装载，纯墙钟末级兜底且不早于 idle） */
  hardMs: number;
  /**
   * 首包预警（默认 120s；0=关闭）：流建立后首个 chunk（含 thinking 增量）未到达时打预警日志，
   * 不中止——深度思考模型（o1/r1 类）首 token 前静默可达数分钟，120s 只提示不误杀
   */
  firstChunkWarnMs: number;
  /**
   * 首包超时（默认 600s；0=关闭）：首个 chunk 未到达的终止时限。
   * info 针对网关「收请求不吐首包」黑洞：idle watchdog 对此要等满 15 分钟，
   * 首包超时把「零字节挂死」的终止判定提前到 10 分钟；预警后仍未到达才触发；
   * 首包到达后即解除，交回 idle watchdog
   */
  firstChunkMs: number;
};

/** 超时来源（idle=空闲看门狗；hard=单轮硬上限；first-chunk=首包超时；tool=工具看门狗） */
export type StreamTimeoutReason = 'idle' | 'hard' | 'first-chunk' | 'tool';

/** 未知值解析为正毫秒数（非有限正数返回 undefined） */
export function toPositiveMs(raw: unknown): number | undefined {
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/**
 * 解析流超时配置：env（部署级覆盖，最高）> 设置域（渲染层「执行与安全」页）> 默认值
 * @param settings agent 设置域快照（streamIdleTimeoutMs/roundHardTimeoutMs/streamIdleWatchdogEnabled）
 */
export function resolveStreamTimeoutConfig(
  settings?: Record<string, unknown>,
): StreamTimeoutConfig {
  const idleEnv = parseInt(process.env.YUNA_AGENT_STREAM_IDLE_MS || '', 10);
  const idleSetting = toPositiveMs(settings?.streamIdleTimeoutMs);
  const idleMs =
    (Number.isFinite(idleEnv) && idleEnv > 0 ? idleEnv : undefined) ??
    idleSetting ??
    900_000;
  const hardRaw = resolveRoundHardTimeoutMs(settings);
  // info watchdog 开关：env 关闭值（0/false/off/no，忽略大小写）
  // 或设置域显式 false 时关闭
  const watchdogEnv = (process.env.YUNA_AGENT_STREAM_WATCHDOG ?? '').trim().toLowerCase();
  const idleWatchdogEnabled =
    !['0', 'false', 'off', 'no'].includes(watchdogEnv) &&
    settings?.streamIdleWatchdogEnabled !== false;
  // info 首包预警/终止：env（YUNA_AGENT_STREAM_FIRST_CHUNK_WARN_MS / YUNA_AGENT_STREAM_FIRST_CHUNK_MS，
  // 0 显式关闭）> 默认 120s 预警 / 600s 终止；不读设置域——属于传输层保护参数，与 idle（用户体验可调）语义不同
  const firstChunkWarnEnv = parseInt(process.env.YUNA_AGENT_STREAM_FIRST_CHUNK_WARN_MS || '', 10);
  const firstChunkWarnMs = Number.isFinite(firstChunkWarnEnv)
    ? Math.max(0, firstChunkWarnEnv)
    : 120_000;
  const firstChunkEnv = parseInt(process.env.YUNA_AGENT_STREAM_FIRST_CHUNK_MS || '', 10);
  const firstChunkMs = Number.isFinite(firstChunkEnv)
    ? Math.max(0, firstChunkEnv)
    : 600_000;
  return {
    idleMs,
    idleWatchdogEnabled,
    firstChunkWarnMs,
    firstChunkMs,
    // info 整轮硬上限缺省 1h 轮级墙钟（0 显式关闭）；启用时不得早于 idle，避免临界抖动
    hardMs: hardRaw > 0 ? Math.max(hardRaw, idleMs) : 0,
  };
}

/**
 * 单轮硬超时缺省值（4 小时轮级墙钟末级兜底，避免长工具链任务被短墙钟误杀；
 * 重试不延长调用方时限，env/设置域可覆盖，0 显式关闭）
 */
export const DEFAULT_ROUND_HARD_TIMEOUT_MS = 14_400_000;

/**
 * 解析单轮硬超时（毫秒）：轮级墙钟末级兜底，缺省 4 小时（0 显式关闭，非法值回落）。
 * 优先级：env（YUNA_AGENT_ROUND_HARD_MS，0 显式关闭）> 设置域 roundHardTimeoutMs > 缺省 14_400_000。
 */
export function resolveRoundHardTimeoutMs(
  settings?: Record<string, unknown>,
): number {
  const envRaw = process.env.YUNA_AGENT_ROUND_HARD_MS;
  if (envRaw !== undefined) {
    const parsed = Number(envRaw);
    if (Number.isFinite(parsed) && parsed >= 0) {
      return parsed;
    }
  }
  const setting = settings?.roundHardTimeoutMs;
  if (typeof setting === 'number' && Number.isFinite(setting) && setting >= 0) {
    return setting;
  }
  return DEFAULT_ROUND_HARD_TIMEOUT_MS;
}

/**
 * 解析子代理流空闲超时：env（YUNA_SUB_AGENT_STREAM_IDLE_MS，最高）> 设置域 streamIdleTimeoutMs > 默认 300s
 * 子代理提示词较短但中转站首包可能偏慢，120s 偏紧导致慢链路下规划/调研被误杀
 * @param settings agent 设置域快照
 */
export function resolveSubStreamIdleTimeoutMs(
  settings?: Record<string, unknown>,
): number {
  const env = parseInt(process.env.YUNA_SUB_AGENT_STREAM_IDLE_MS || '', 10);
  if (Number.isFinite(env) && env > 0) {
    return env;
  }
  return toPositiveMs(settings?.streamIdleTimeoutMs) ?? 300_000;
}

/**
 * 解析工具看门狗挂钟（毫秒）：工具执行窗口（pause 期间）的纯墙钟兜底，
 * 防挂死工具使整轮永久挂起。优先级：env（YUNA_AGENT_TOOL_WATCHDOG_MS，0 显式关闭）> 默认 30 分钟。
 * 审批门等待同属 pause 窗口但共享同一挂钟（到达即告警并可中止，用户长时间不在场同样兜底）。
 */
export function resolveToolWatchdogMs(): number {
  const envRaw = process.env.YUNA_AGENT_TOOL_WATCHDOG_MS;
  if (envRaw !== undefined) {
    const parsed = Number(envRaw);
    if (Number.isFinite(parsed) && parsed >= 0) {
      return parsed;
    }
  }
  return 30 * 60_000;
}

/**
 * 创建流超时管理器：空闲 watchdog（超时触发 onAbort）+ 可选单轮硬超时（整轮纯墙钟末级兜底，默认不限制）
 * 附加观测能力：idle 半程 warning 日志 + stall 统计
 * （chunk 间隔 >30s 记次数与累计时长，stop() 返回供排障）
 * 用法：start() → 每个 chunk 到达时 onChunk() → 结束时 stop()
 * @param onFirstChunkWarn 首包预警回调（可选；预警到点且首包未到时触发，
 * 供调用方升级为用户交互——弹窗询问继续等待/立即终止；缺省仅打日志）
 */
export function createStreamTimeoutManager(
  config: StreamTimeoutConfig,
  onAbort: (reason: StreamTimeoutReason) => void,
  log?: { warn: (msg: string) => void },
  onFirstChunkWarn?: () => void,
) {
  const logger = log ?? { warn: (msg: string) => console.warn(`[StreamTimeout] ${msg}`) };
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let hardTimer: ReturnType<typeof setTimeout> | null = null;
  let warnTimer: ReturnType<typeof setTimeout> | null = null;
  let firstChunkTimer: ReturnType<typeof setTimeout> | null = null;
  let firstChunkWarnTimer: ReturnType<typeof setTimeout> | null = null;
  // info 工具看门狗：工具执行窗口（pause 期间）的纯墙钟兜底，防挂死工具使整轮永久挂起
  let toolTimer: ReturnType<typeof setTimeout> | null = null;
  let aborted = false;
  // info stall 观测：chunk 间隔超过 STALL_THRESHOLD_MS 记一次，累计时长供 stop() 返回
  let lastChunkAt = 0;
  let stallCount = 0;
  let stallTotalMs = 0;
  let firstChunkSeen = false;
  // info 暂停深度：shared 工具可并发，单布尔会被先完成者提前解锁；0 表示全部本地工作结束
  let pauseDepth = 0;

  const STALL_THRESHOLD_MS = 30_000;

  const clearIdle = (): void => {
    if (idleTimer !== null) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  };

  const clearWarn = (): void => {
    if (warnTimer !== null) {
      clearTimeout(warnTimer);
      warnTimer = null;
    }
  };

  const clearFirstChunk = (): void => {
    if (firstChunkTimer !== null) {
      clearTimeout(firstChunkTimer);
      firstChunkTimer = null;
    }
  };

  const clearFirstChunkWarn = (): void => {
    if (firstChunkWarnTimer !== null) {
      clearTimeout(firstChunkWarnTimer);
      firstChunkWarnTimer = null;
    }
  };

  const clearTool = (): void => {
    if (toolTimer !== null) {
      clearTimeout(toolTimer);
      toolTimer = null;
    }
  };

  /**
   * 装载首包看门狗（两级）：start() 时未收到首 chunk 期间——
   * firstChunkWarnMs 到点仅打预警（不中止，兼容深度思考模型首 token 前长时间静默）；
   * firstChunkMs 到点触发 first-chunk 中止（网关零字节挂死的终止判定）。
   * onChunk() 首次到达即全部解除；pause/resume 不重建（首包等待是连续墙钟窗口，
   * 本地工作暂停只发生在首包已到后的工具循环阶段，语义上互斥）
   */
  const armFirstChunk = (): void => {
    clearFirstChunk();
    clearFirstChunkWarn();
    if (aborted) {
      return;
    }
    // info 预警级（firstChunkWarnMs<=0 关闭）：只提示排障，不影响流
    if (config.firstChunkWarnMs > 0) {
      firstChunkWarnTimer = setTimeout(() => {
        if (aborted || firstChunkSeen) return;
        logger.warn(
          `流首包预警：${(config.firstChunkWarnMs / 1000).toFixed(0)}s 未收到任何流数据，将在 ${(config.firstChunkMs / 1000).toFixed(0)}s 后中止`,
        );
        // info 预警升级钩子：调用方可挂用户交互（继续等待/立即终止）；回调异常不影响看门狗
        try {
          onFirstChunkWarn?.();
        } catch {
          /* 预警回调失败降级为纯日志预警 */
        }
      }, config.firstChunkWarnMs);
    }
    // info 终止级（firstChunkMs<=0 关闭）：到点即中止流
    if (config.firstChunkMs > 0) {
      firstChunkTimer = setTimeout(() => {
        if (aborted || firstChunkSeen) return;
        aborted = true;
        logger.warn(
          `流首包超时：${(config.firstChunkMs / 1000).toFixed(0)}s 未收到任何流数据，中止流`,
        );
        onAbort('first-chunk');
      }, config.firstChunkMs);
    }
  };

  const resetIdle = (): void => {
    clearIdle();
    clearWarn();
    if (!config.idleWatchdogEnabled || aborted) {
      return;
    }
    // info idle 半程 warning：提前提示「即将空闲超时」，给排障留观测窗口
    if (config.idleMs >= 20_000) {
      warnTimer = setTimeout(() => {
        if (aborted) return;
        logger.warn(
          `流空闲预警：${(config.idleMs / 2 / 1000).toFixed(0)}s 无新数据，将在 ${(config.idleMs / 1000).toFixed(0)}s 后中止`,
        );
      }, Math.floor(config.idleMs / 2));
    }
    idleTimer = setTimeout(() => {
      if (aborted) return;
      aborted = true;
      logger.warn(`流空闲超时：${(config.idleMs / 1000).toFixed(0)}s 无新数据，中止流`);
      onAbort('idle');
    }, config.idleMs);
  };

  /**
   * 装载硬超时计时器（整轮纯墙钟末级兜底）。
   * 刻意不被本地工作（工具/审批/子代理等待）暂停：这些窗口的 idle 看门狗已被挂起，
   * 若某个等待永不结算，只有这道整轮墙钟能兜住，故保持纯墙钟语义。
   */
  const armHard = (): void => {
    hardTimer = setTimeout(() => {
      if (aborted) return;
      aborted = true;
      logger.warn(`单轮硬超时：${(config.hardMs / 1000).toFixed(0)}s，中止流`);
      onAbort('hard');
    }, config.hardMs);
  };

  /**
   * 装载工具看门狗（工具执行窗口纯墙钟兜底）：挂钟覆盖工具执行与审批门等待的整个 pause 窗口，
   * 到点告警并以 'tool' 原因中止（挂死工具/长期无人审批不再永久挂起整轮）。
   * 预算 ≤0（显式关闭）时不装载；resume/tool 到点/stop 解除。
   */
  const armTool = (): void => {
    clearTool();
    const toolWatchdogMs = resolveToolWatchdogMs();
    if (!(toolWatchdogMs > 0)) {
      return;
    }
    toolTimer = setTimeout(() => {
      if (aborted) return;
      aborted = true;
      logger.warn(
        `工具看门狗超时：${(toolWatchdogMs / 1000).toFixed(0)}s 内工具未结算，中止流`,
      );
      onAbort('tool');
    }, toolWatchdogMs);
  };

  return {
    /** 启动（重置全部计时器） */
    start(): void {
      aborted = false;
      lastChunkAt = Date.now();
      firstChunkSeen = false;
      pauseDepth = 0;
      resetIdle();
      // info 首包看门狗装载（firstChunkMs<=0 关闭；首 chunk 到达时在 onChunk 解除）
      armFirstChunk();
      // info 硬上限缺省 1h 轮级墙钟（0 显式关闭），仅在 >0 时装载（纯墙钟，不受 pause 影响）
      if (config.hardMs > 0) {
        armHard();
      }
    },
    /** 每个 chunk 到达时调用（重置空闲计时 + stall 统计；首 chunk 只建基线不计停顿） */
    onChunk(): void {
      const now = Date.now();
      // info 暂停期间（如 wait_agent）不统计 stall；事件可能在 resume 之前到达，
      // info 因此必须在这里吞掉间隔并推进基线，不能只依赖 resume 重置
      if (pauseDepth > 0) {
        firstChunkSeen = true;
        lastChunkAt = now;
        clearFirstChunk();
        clearFirstChunkWarn();
        return;
      }
      if (firstChunkSeen && lastChunkAt > 0) {
        const gap = now - lastChunkAt;
        if (gap > STALL_THRESHOLD_MS) {
          stallCount += 1;
          stallTotalMs += gap;
        }
      }
      firstChunkSeen = true;
      lastChunkAt = now;
      // info 首包已到达：卸载首包预测与终止看门狗，超时监控交回 idle watchdog
      clearFirstChunk();
      clearFirstChunkWarn();
      resetIdle();
    },
    /**
     * 本地工作窗口（工具执行/审批/子代理等待）暂停 idle watchdog（不中止）；
     * 硬超时为整轮纯墙钟末级兜底，刻意不受 pause 影响（等待永不结算时由其兜住）；
     * 工具看门狗在 pause 时装载（工具执行窗口的挂钟兜底）
     */
    pause(): void {
      pauseDepth += 1;
      clearIdle();
      clearWarn();
      armTool();
    },
    /** 本地工作结束恢复 idle watchdog（重建计时，不计 stall）并解除工具看门狗 */
    resume(): void {
      if (pauseDepth > 0) {
        pauseDepth -= 1;
      }
      // info 仍有并发工具在跑时保持暂停态，不能由先完成者提前解锁
      if (pauseDepth > 0) {
        return;
      }
      clearTool();
      // 工具/暂停期间没有模型 chunk，恢复时重置基线，避免把工具耗时计入 stall
      lastChunkAt = Date.now();
      resetIdle();
    },
    /**
     * 重装首包看门狗（流重建点专用）：salvage/续写/折入等路径以新的 streamText 重建流时，
     * 首包已在前一轮到达并被 onChunk 解除——重建流是新的「等待首事件」窗口，
     * 不重装则重建流零字节挂死时只能等满 idle。先重置首包标志再装载两级看门狗
     */
    rearmFirstChunk(): void {
      firstChunkSeen = false;
      lastChunkAt = Date.now();
      armFirstChunk();
    },
    /** 结束清理（返回中止状态与 stall 观测数据） */
    stop(): { aborted: boolean; stallCount: number; stallTotalMs: number } {
      clearIdle();
      clearWarn();
      clearFirstChunk();
      clearFirstChunkWarn();
      clearTool();
      pauseDepth = 0;
      if (hardTimer !== null) {
        clearTimeout(hardTimer);
        hardTimer = null;
      }
      return { aborted, stallCount, stallTotalMs };
    },
    isAborted: (): boolean => aborted,
  };
}
