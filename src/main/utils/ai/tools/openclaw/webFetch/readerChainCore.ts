/**
 * reader 回退链：按顺序尝试提取器并记录每一级的成功或失败原因
 */
import { detectRenderedWall } from './botWallCore';
import type { ExtractMode } from '../utils/webFetchUtils';

// 提取器名称
export type ReaderMethod = 'site' | 'readability' | 'firecrawl' | 'basic' | 'plain';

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
}

// 单个提取器
export type ReaderExtractor = (context: ReaderContext) => Promise<ReaderCandidate | null>;

// 回退链依赖，测试时全部可替换为桩
export interface ReaderChainDeps {
  site?: ReaderExtractor;
  readability?: ReaderExtractor;
  firecrawl?: ReaderExtractor;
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
  stages.push({ method: 'basic', run: deps.basic });
  stages.push({ method: 'plain', run: deps.plain });
  return stages;
}

// 远端 reader 方法，其返回文本可能是目标站点墙页
const REMOTE_READER_METHODS = new Set<ReaderMethod>(['firecrawl']);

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

  for (const stage of buildStages(options, deps)) {
    let candidate: ReaderCandidate | null = null;
    try {
      candidate = await stage.run(context);
    } catch (error) {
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
