/**
 * reader 回退链：按顺序尝试提取器并记录每一级的成功或失败原因
 */
import { deadline, timeoutOf } from '@deepseek-ai/dsh-timeout';

import { detectRenderedWall } from './botWallCore';
import type { ExtractMode } from '../utils/webFetchUtils';

// 提取器名称
export type ReaderMethod =
  | 'site'
  | 'readability'
  | 'firecrawl'
  | 'fullpage'
  | 'basic'
  | 'plain';

// 提取器返回结果
export interface ReaderCandidate {
  method: ReaderMethod;
  text: string;
  title?: string;
  warning?: string;
}

// 提取器入参
export interface ReaderContext {
  url: string;
  html: string;
  extractMode: ExtractMode;
  // 单级预算中止信号（远端提取器用于取消真实请求）
  signal?: AbortSignal;
}

// 单个提取器
export type ReaderExtractor = (context: ReaderContext) => Promise<ReaderCandidate | null>;

// 回退链依赖，测试时全部可替换为桩
export interface ReaderChainDeps {
  site?: ReaderExtractor;
  readability?: ReaderExtractor;
  firecrawl?: ReaderExtractor;
  // 整页保真渲染级（主内容选择失败后启用）
  fullpage?: ReaderExtractor;
  basic: ReaderExtractor;
  plain: ReaderExtractor;
}

// 回退链开关
export interface ReaderChainOptions {
  url: string;
  html: string;
  extractMode: ExtractMode;
  siteReadersEnabled?: boolean;
  readabilityEnabled?: boolean;
  firecrawlEnabled?: boolean;
  // 整页保真渲染开关（默认关闭；reader 管线默认开启）
  fullPage?: boolean;
  // 整条链的总预算（毫秒，缺省不限；本地提取器在预算耗尽后仍可兜底）
  overallTimeoutMs?: number;
  // 远端提取器单级预算（毫秒，缺省且上限 10 秒）
  remoteTimeoutMs?: number;
}

// 单次尝试记录
export interface ReaderAttempt {
  method: ReaderMethod;
  ok: boolean;
  reason: string;
  chars: number;
}

// 回退链最终结果
export interface ReaderChainResult {
  ok: boolean;
  method: ReaderMethod | 'none';
  text: string;
  title?: string;
  warning?: string;
  attempts: ReaderAttempt[];
}

// 构造尝试记录
function attemptOf(params: {
  method: ReaderMethod;
  ok: boolean;
  reason: string;
  chars: number;
}): ReaderAttempt {
  return params;
}

// 计算实际参与回退的提取器顺序
function buildStages(
  options: ReaderChainOptions,
  deps: ReaderChainDeps,
): Array<{ method: ReaderMethod; run: ReaderExtractor }> {
  const stages: Array<{ method: ReaderMethod; run: ReaderExtractor }> = [];
  if (options.siteReadersEnabled && deps.site) {
    stages.push({ method: 'site', run: deps.site });
  }
  if (options.readabilityEnabled !== false && deps.readability) {
    stages.push({ method: 'readability', run: deps.readability });
  }
  if (options.firecrawlEnabled && deps.firecrawl) {
    stages.push({ method: 'firecrawl', run: deps.firecrawl });
  }
  if (options.fullPage && deps.fullpage) {
    stages.push({ method: 'fullpage', run: deps.fullpage });
  }
  stages.push({ method: 'basic', run: deps.basic });
  stages.push({ method: 'plain', run: deps.plain });
  return stages;
}

// 远端 reader 方法，其返回文本可能是目标站点墙页
const REMOTE_READER_METHODS = new Set<ReaderMethod>(['firecrawl']);

// 远端 reader 单级预算上限（毫秒），避免挂起端点耗尽整条链
export const REMOTE_READER_MAX_MS = 10_000;

// 归一远端预算：非法值回退上限，超出上限时钳制
export function normalizeRemoteReaderTimeoutMs(value?: number): number {
  if (value === undefined || !Number.isFinite(value) || value <= 0) {
    return REMOTE_READER_MAX_MS;
  }
  return Math.min(REMOTE_READER_MAX_MS, Math.floor(value));
}

// 单级超时标记错误
class ReaderStageTimeoutError extends Error {
  // 触发的预算（毫秒）
  readonly budgetMs: number;

  constructor(budgetMs: number) {
    super(`Reader stage budget exhausted after ${budgetMs}ms`);
    this.name = 'ReaderStageTimeoutError';
    this.budgetMs = budgetMs;
  }
}

// 在预算内执行单级提取器（超时中止并抛出预算错误，便于继续回退）
async function runStageWithBudget(
  run: ReaderExtractor,
  context: ReaderContext,
  budgetMs: number | undefined,
): Promise<ReaderCandidate | null> {
  if (budgetMs === undefined) {
    return run(context);
  }
  const stageDeadline = deadline(undefined, budgetMs, 'READER_STAGE_TIMEOUT');
  const expired = new Promise<never>((_resolve, reject) => {
    stageDeadline.signal.addEventListener(
      'abort',
      () => reject(new ReaderStageTimeoutError(budgetMs)),
      { once: true },
    );
  });
  try {
    return await Promise.race([run({ ...context, signal: stageDeadline.signal }), expired]);
  } catch (error) {
    // 预算触发的中止统一归类为超时，忽略提取器内部的取消错误
    if (timeoutOf(stageDeadline.signal, 'READER_STAGE_TIMEOUT')) {
      throw new ReaderStageTimeoutError(budgetMs);
    }
    throw error;
  } finally {
    stageDeadline[Symbol.dispose]();
  }
}

// 执行回退链
export async function runReaderChain(
  options: ReaderChainOptions,
  deps: ReaderChainDeps,
): Promise<ReaderChainResult> {
  const context: ReaderContext = {
    url: options.url,
    html: options.html,
    extractMode: options.extractMode,
  };
  const attempts: ReaderAttempt[] = [];
  // 远端单级预算与整条链截止时间
  const remoteBudgetMs = normalizeRemoteReaderTimeoutMs(options.remoteTimeoutMs);
  const overallMs =
    typeof options.overallTimeoutMs === 'number' &&
    Number.isFinite(options.overallTimeoutMs) &&
    options.overallTimeoutMs > 0
      ? Math.floor(options.overallTimeoutMs)
      : undefined;
  const deadlineAt = overallMs === undefined ? undefined : Date.now() + overallMs;

  for (const stage of buildStages(options, deps)) {
    const remainingMs = deadlineAt === undefined ? undefined : deadlineAt - Date.now();
    const isRemote = REMOTE_READER_METHODS.has(stage.method);
    // 整体预算耗尽后远端阶段直接跳过，本地提取器仍可兜底
    if (isRemote && remainingMs !== undefined && remainingMs <= 0) {
      attempts.push(
        attemptOf({ method: stage.method, ok: false, reason: 'budget', chars: 0 }),
      );
      continue;
    }
    // 远端取单级预算与剩余预算的较小值；本地在总预算内执行，耗尽后不限时
    const stageBudgetMs = isRemote
      ? Math.min(remoteBudgetMs, remainingMs ?? remoteBudgetMs)
      : remainingMs !== undefined && remainingMs > 0
        ? remainingMs
        : undefined;

    let candidate: ReaderCandidate | null = null;
    try {
      candidate = await runStageWithBudget(stage.run, context, stageBudgetMs);
    } catch (error) {
      if (error instanceof ReaderStageTimeoutError) {
        attempts.push(
          attemptOf({
            method: stage.method,
            ok: false,
            reason: `timeout:${error.budgetMs}ms`,
            chars: 0,
          }),
        );
        continue;
      }
      const message = error instanceof Error ? error.message : String(error);
      attempts.push(
        attemptOf({ method: stage.method, ok: false, reason: `error:${message}`, chars: 0 }),
      );
      continue;
    }

    const text = candidate?.text?.trim() ?? '';
    if (!text) {
      attempts.push(
        attemptOf({ method: stage.method, ok: false, reason: 'empty', chars: 0 }),
      );
      continue;
    }

    // 仅对远端 reader 输出做墙页复检，避免误伤本地正常短页
    if (REMOTE_READER_METHODS.has(stage.method)) {
      const wall = detectRenderedWall({ text, title: candidate?.title });
      if (wall.blocked) {
        attempts.push(
          attemptOf({
            method: stage.method,
            ok: false,
            reason: `wall:${wall.reason}`,
            chars: text.length,
          }),
        );
        continue;
      }
    }

    attempts.push(
      attemptOf({ method: stage.method, ok: true, reason: 'ok', chars: text.length }),
    );
    return {
      ok: true,
      method: stage.method,
      text: candidate?.text ?? '',
      title: candidate?.title,
      warning: candidate?.warning,
      attempts,
    };
  }

  return { ok: false, method: 'none', text: '', attempts };
}
