// info Claude Agent SDK 会话预热查询管理器
// info 预先创建 SDK Query 实例并缓存，减少首次查询的等待时间
// info 支持基于签名的预热实例匹配、LRU 淘汰、空闲过期清理

import {
  query,
  startup,
  type Options,
  type Query,
} from '@anthropic-ai/claude-agent-sdk';
import { aiLogger } from '../../../logger';

const logger = aiLogger;

// info 默认空闲 TTL（5 分钟）
const DEFAULT_IDLE_TTL_MS = 300_000;

// info 默认最大池大小
const DEFAULT_MAX_POOL_SIZE = 5;

// info 清理定时器间隔（60 秒）
const SWEEP_INTERVAL_MS = 60_000;

// info 预热查询请求（描述一个预热查询的输入参数）
export interface WarmQueryRequest {
  // info SDK Options 的序列化签名（用于匹配预热实例）
  sdkOptionsSignature: string;
  // info SDK Options 对象（传递给 query() 或 startup()）
  sdkOptions: Options;
  // info startup() 初始化超时（毫秒），仅 startup 预热路径使用
  initializeTimeoutMs?: number;
}

// info 预热查询条目
interface WarmQueryEntry {
  // info 预热请求
  request: WarmQueryRequest;
  // info SDK Query 实例（startup 和 query 预热路径都使用）
  queryInstance: Query | null;
  // info 预热模式：'startup' 优先使用 startup()，'query' 回退使用 query()
  prewarmMode: 'startup' | 'query';
  // info 创建时间戳
  createdAt: number;
  // info 最后访问时间戳
  lastAccessedAt: number;
}

// info 预热管理器构造选项
export interface WarmQueryManagerOptions {
  // info 空闲 TTL（毫秒）
  idleTtlMs?: number;
  // info 最大池大小
  maxPoolSize?: number;
}

// info Claude Code 会话预热查询管理器
// info 维护一个预热实例池，按签名索引，支持 LRU 淘汰和定时清理
export class ClaudeCodeWarmQueryManager {
  // info 预热池（signature → entry）
  private pool: Map<string, WarmQueryEntry> = new Map();

  // info 空闲 TTL（默认 5 分钟）
  private idleTtlMs: number;

  // info 最大池大小
  private maxPoolSize: number;

  // info 清理定时器
  private sweepTimer: NodeJS.Timeout | null = null;

  // info 构造函数
  // info 初始化 TTL、池大小配置，并启动定期清理定时器
  constructor(options?: WarmQueryManagerOptions) {
    this.idleTtlMs = options?.idleTtlMs ?? DEFAULT_IDLE_TTL_MS;
    this.maxPoolSize = options?.maxPoolSize ?? DEFAULT_MAX_POOL_SIZE;

    // info 启动定期清理定时器
    this.sweepTimer = setInterval(() => {
      this.sweepExpired();
    }, SWEEP_INTERVAL_MS);

    // info 使用 unref 以允许进程退出（与 AgentSessionRuntimeService 的清扫定时器一致）
    if (this.sweepTimer && typeof this.sweepTimer.unref === 'function') {
      this.sweepTimer.unref();
    }

    logger.info('[ClaudeCodeWarmQueryManager] 预热管理器已初始化', {
      idleTtlMs: this.idleTtlMs,
      maxPoolSize: this.maxPoolSize,
    });
  }

  // info 预热查询
  // info 优先使用 SDK startup() API（0.3.185+）预初始化子进程，减少首次查询延迟
  // info startup 不可用或同步失败时回退到 query() API（向后兼容）
  // info 池满时淘汰最旧条目，签名已存在时刷新访问时间
  // info 返回是否成功创建
  async prewarm(request: WarmQueryRequest): Promise<boolean> {
    const { sdkOptionsSignature, sdkOptions, initializeTimeoutMs } = request;

    // info 签名已存在：刷新访问时间并返回成功
    const existing = this.pool.get(sdkOptionsSignature);
    if (existing) {
      existing.lastAccessedAt = Date.now();
      logger.info('[ClaudeCodeWarmQueryManager] 预热签名已存在，刷新访问时间', {
        sdkOptionsSignature,
      });
      return true;
    }

    // info 池已满：淘汰最旧条目
    if (this.pool.size >= this.maxPoolSize) {
      this.evictOldest();
    }

    // info 创建新的预热条目（默认 query 模式，后续可能改为 startup）
    const entry: WarmQueryEntry = {
      request,
      queryInstance: null,
      prewarmMode: 'query',
      createdAt: Date.now(),
      lastAccessedAt: Date.now(),
    };

    // info 先占位，避免并发时超出池大小
    this.pool.set(sdkOptionsSignature, entry);

    // info 构建预热用的 prompt（从 systemPrompt 提取）
    const prewarmPrompt = extractPrewarmPrompt(sdkOptions);

    // info 优先尝试 startup() 预热路径（SDK 0.3.185+）
    // info startup() 预初始化子进程（spawn + initialize handshake），
    // info 随后 warmQuery.query() 直接写入就绪进程，无启动延迟
    if (typeof startup === 'function') {
      try {
        // info await startup() 等待子进程预初始化完成
        const warmQuery = await startup({
          options: sdkOptions,
          initializeTimeoutMs,
        });

        // info 用 WarmQuery 创建 Query 实例（子进程已就绪，无启动延迟）
        entry.queryInstance = warmQuery.query(prewarmPrompt);
        entry.prewarmMode = 'startup';

        logger.info('[ClaudeCodeWarmQueryManager] startup 预热实例已创建', {
          sdkOptionsSignature,
          poolSize: this.pool.size,
        });

        return true;
      } catch (error) {
        // info startup 失败（同步抛错或 Promise reject）：记录警告并回退到 query() 路径
        logger.warn('[ClaudeCodeWarmQueryManager] startup 不可用，回退到 query() 预热', {
          sdkOptionsSignature,
          error,
        });
      }
    }

    // info 回退路径：使用 query() API 创建异步迭代器实例
    try {
      // info 调用 SDK query() 创建异步迭代器实例
      entry.queryInstance = query({
        prompt: prewarmPrompt,
        options: sdkOptions,
      });
      entry.prewarmMode = 'query';

      logger.info('[ClaudeCodeWarmQueryManager] query 预热实例已创建', {
        sdkOptionsSignature,
        poolSize: this.pool.size,
      });

      return true;
    } catch (error) {
      // info 创建失败：删除占位条目并记录警告
      this.pool.delete(sdkOptionsSignature);
      logger.warn('[ClaudeCodeWarmQueryManager] 预热创建失败', {
        sdkOptionsSignature,
        error,
      });
      return false;
    }
  }

  // info 消费预热实例
  // info 从池中取出匹配的预热实例（取出后从池中删除）
  // info startup 和 query 预热路径都通过此方法同步消费 Query 实例
  // info 无匹配时返回 null
  consume(sdkOptionsSignature: string): Query | null {
    const entry = this.pool.get(sdkOptionsSignature);
    if (!entry) {
      return null;
    }

    // info 更新最后访问时间后从池中移除
    entry.lastAccessedAt = Date.now();
    const queryInstance = entry.queryInstance;
    this.pool.delete(sdkOptionsSignature);

    logger.info('[ClaudeCodeWarmQueryManager] 预热实例已消费', {
      sdkOptionsSignature,
      hasInstance: queryInstance !== null,
      prewarmMode: entry.prewarmMode,
      poolSize: this.pool.size,
    });

    return queryInstance;
  }

  // info 关闭指定签名的预热实例
  // info 调用 queryInstance.return?.() 释放资源并从池中删除
  close(signature: string): void {
    const entry = this.pool.get(signature);
    if (!entry) {
      return;
    }

    // info 根据预热模式释放对应资源
    this.releaseEntry(entry, signature);

    this.pool.delete(signature);
    logger.info('[ClaudeCodeWarmQueryManager] 预热实例已关闭', {
      signature,
      prewarmMode: entry.prewarmMode,
      poolSize: this.pool.size,
    });
  }

  // info 关闭所有预热实例
  // info 遍历池中所有条目，逐一释放资源后清空池
  closeAll(): void {
    const closedCount = this.pool.size;

    for (const [signature, entry] of this.pool) {
      this.releaseEntry(entry, signature);
    }

    this.pool.clear();
    logger.info('[ClaudeCodeWarmQueryManager] 所有预热实例已关闭', {
      closedCount,
    });
  }

  // info 获取当前池中所有签名列表
  getWarmSignatures(): string[] {
    return Array.from(this.pool.keys());
  }

  // info 获取当前池大小
  getPoolSize(): number {
    return this.pool.size;
  }

  // info 获取池统计信息
  getStats(): { poolSize: number; maxPoolSize: number } {
    return {
      poolSize: this.pool.size,
      maxPoolSize: this.maxPoolSize,
    };
  }

  // info 获取所有预热的会话 ID 列表
  // info 用于判断哪些会话的预热实例需要清理（如文件扫描时）
  getWarmAgentSessionIds(): string[] {
    return Array.from(this.pool.keys());
  }

  // info 按会话 ID 预热
  // info 代理到 prewarm()，使用 sessionId 作为签名
  // info 用于 onSessionIdle 回调，在会话空闲时自动预热
  async prewarmAgentSession(sessionId: string, sdkOptions: Options): Promise<boolean> {
    const signature = createClaudeCodeWarmQuerySignature(sdkOptions);
    return this.prewarm({ sdkOptionsSignature: signature, sdkOptions });
  }

  // info 按会话 ID 关闭预热实例
  // info 代理到 close()，使用 sessionId 查找
  // info 用于清理特定会话的预热资源
  closeAgentSessionWarm(sessionId: string): void {
    if (this.pool.has(sessionId)) {
      this.close(sessionId);
    }
  }

  // info 销毁管理器
  // info 关闭所有实例并停止清理定时器
  destroy(): void {
    this.closeAll();

    if (this.sweepTimer) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }

    logger.info('[ClaudeCodeWarmQueryManager] 管理器已销毁');
  }

  // info 释放预热条目资源
  // info startup 和 query 预热路径都通过 queryInstance.return?.() 释放 Query 迭代器
  private releaseEntry(entry: WarmQueryEntry, signature: string): void {
    if (entry.queryInstance) {
      try {
        entry.queryInstance.return?.();
      } catch (error) {
        // info 单个实例关闭失败不影响其他实例
        logger.warn('[ClaudeCodeWarmQueryManager] 关闭预热实例失败', {
          signature,
          error,
        });
      }
    }
  }

  // info 清理过期条目
  // info 遍历池，删除超过 idleTtlMs 未访问的条目
  private sweepExpired(): void {
    const now = Date.now();
    const expiredSignatures: string[] = [];

    for (const [signature, entry] of this.pool) {
      if (now - entry.lastAccessedAt > this.idleTtlMs) {
        expiredSignatures.push(signature);
      }
    }

    if (expiredSignatures.length === 0) {
      return;
    }

    // info 对每个过期条目调用 close 释放资源
    for (const signature of expiredSignatures) {
      this.close(signature);
    }

    logger.info('[ClaudeCodeWarmQueryManager] 已清理过期预热条目', {
      sweptCount: expiredSignatures.length,
      poolSize: this.pool.size,
    });
  }

  // info 淘汰最旧条目（LRU 策略）
  // info 找到 lastAccessedAt 最小的条目并关闭删除
  private evictOldest(): void {
    let oldestSignature: string | null = null;
    let oldestAccessedAt = Infinity;

    for (const [signature, entry] of this.pool) {
      if (entry.lastAccessedAt < oldestAccessedAt) {
        oldestAccessedAt = entry.lastAccessedAt;
        oldestSignature = signature;
      }
    }

    if (oldestSignature !== null) {
      this.close(oldestSignature);
      logger.info('[ClaudeCodeWarmQueryManager] 已淘汰最旧预热条目', {
        evictedSignature: oldestSignature,
        poolSize: this.pool.size,
      });
    }
  }
}

// info 从 Options 中提取预热用 prompt
// info systemPrompt 可能为 string | string[] | { type: 'preset'; ... }
// info 统一提取字符串表示作为预热启动提示
function extractPrewarmPrompt(sdkOptions: Options): string {
  const sp = sdkOptions.systemPrompt;
  if (!sp) {
    return '';
  }

  if (typeof sp === 'string') {
    return sp;
  }

  if (Array.isArray(sp)) {
    return sp.join('\n');
  }

  // info preset 类型：提取 append 字段
  return (sp as { append?: string }).append ?? '';
}

// info ============ 增强签名工具 ============

// info 深度规范化对象用于签名
// info 移除 undefined 值、排序键、处理函数和循环引用
function normalizeForSignature(value: unknown, seen = new WeakSet<object>()): unknown {
  if (value === undefined) return undefined;
  if (value === null || typeof value !== 'object') {
    return typeof value === 'function' ? '[function]' : value;
  }
  if (typeof value === 'function') return '[function]';
  if (seen.has(value)) return '[circular]';
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => normalizeForSignature(item, seen));
  }

  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));

  return Object.fromEntries(entries.map(([key, item]) => [key, normalizeForSignature(item, seen)]));
}

// info 认证环境变量键名列表
// info 这些键的值在签名前会被剥离，避免密钥轮换导致签名不匹配
const CREDENTIAL_ENV_KEYS = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN'] as const;

// info 替换 MCP 服务器中的 live instance 为稳定描述符
// info 避免循环引用导致 JSON.stringify 失败
function sanitizeMcpServersForSignature(mcpServers: Options['mcpServers']): unknown {
  if (!mcpServers || typeof mcpServers !== 'object') return mcpServers;

  const sanitized: Record<string, unknown> = {};
  for (const [key, config] of Object.entries(mcpServers)) {
    if (config && typeof config === 'object' && 'instance' in config) {
      const rest = { ...(config as Record<string, unknown>) };
      delete rest.instance;
      sanitized[key] = rest;
    } else {
      sanitized[key] = config;
    }
  }
  return sanitized;
}

// info 剥离认证环境变量（不修改原对象）
// info 确保密钥轮换不影响签名匹配
function stripCredentialEnvForSignature(options: Options): Options {
  const env = options.env;
  if (!env || !CREDENTIAL_ENV_KEYS.some((key) => key in env)) return options;

  const cleanedEnv = { ...env };
  for (const key of CREDENTIAL_ENV_KEYS) delete cleanedEnv[key];
  return { ...options, env: cleanedEnv };
}

// info 创建增强版预热签名（含凭证指纹）
// info 剥离认证环境变量 + 清除 MCP 实例循环引用 + 深度规范化
export function createClaudeCodeWarmQuerySignature(
  options: Options,
  credentialsFingerprint?: string,
): string {
  const stripped = stripCredentialEnvForSignature(stripWarmQueryOptions(options));
  const signatureSource = stripped.mcpServers
    ? { ...stripped, mcpServers: sanitizeMcpServersForSignature(stripped.mcpServers) }
    : stripped;

  return JSON.stringify({
    options: normalizeForSignature(signatureSource),
    credentials: credentialsFingerprint ?? null,
  });
}

// info 从 Options 中移除不适合预热的字段
// info 返回清理后的副本（不修改原对象）
// info 移除字段：canUseTool / hooks / abortController
export function stripWarmQueryOptions(options: Options): Options {
  // info 浅拷贝后删除不可序列化或会话绑定的字段
  const stripped: Options = { ...options };

  delete (stripped as Options & { canUseTool?: unknown }).canUseTool;
  delete (stripped as Options & { hooks?: unknown }).hooks;
  delete (stripped as Options & { abortController?: unknown }).abortController;

  return stripped;
}
