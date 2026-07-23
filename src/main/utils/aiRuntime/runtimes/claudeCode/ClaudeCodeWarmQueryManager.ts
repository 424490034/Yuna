// info Claude Agent SDK 会话预热查询管理器
// info 预先创建 SDK Query 实例并缓存，减少首次查询的等待时间
// info 支持基于签名的预热实例匹配、LRU 淘汰、空闲过期清理

import {
  query,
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

// info 系统提示词签名的最大截取长度
const SYSTEM_PROMPT_SIGNATURE_LIMIT = 100;

// info 预热查询请求（描述一个预热查询的输入参数）
export interface WarmQueryRequest {
  // info SDK Options 的序列化签名（用于匹配预热实例）
  sdkOptionsSignature: string;
  // info SDK Options 对象（传递给 query()）
  sdkOptions: Options;
}

// info 预热查询条目
interface WarmQueryEntry {
  // info 预热请求
  request: WarmQueryRequest;
  // info SDK Query 实例
  queryInstance: Query | null;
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

    logger.info('[ClaudeCodeWarmQueryManager] 预热管理器已初始化', {
      idleTtlMs: this.idleTtlMs,
      maxPoolSize: this.maxPoolSize,
    });
  }

  // info 预热查询
  // info 创建 SDK query 实例并存入池中
  // info 池满时淘汰最旧条目，签名已存在时刷新访问时间
  // info 返回是否成功创建
  async prewarm(request: WarmQueryRequest): Promise<boolean> {
    const { sdkOptionsSignature, sdkOptions } = request;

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

    // info 创建新的预热条目
    const entry: WarmQueryEntry = {
      request,
      queryInstance: null,
      createdAt: Date.now(),
      lastAccessedAt: Date.now(),
    };

    // info 先占位，避免并发时超出池大小
    this.pool.set(sdkOptionsSignature, entry);

    try {
      // info 构建预热用的 prompt（从 systemPrompt 提取）
      const prewarmPrompt = extractPrewarmPrompt(sdkOptions);

      // info 调用 SDK query() 创建异步迭代器实例
      entry.queryInstance = query({
        prompt: prewarmPrompt,
        options: sdkOptions,
      });

      logger.info('[ClaudeCodeWarmQueryManager] 预热实例已创建', {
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

    // info 释放 SDK Query 资源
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

    this.pool.delete(signature);
    logger.info('[ClaudeCodeWarmQueryManager] 预热实例已关闭', {
      signature,
      poolSize: this.pool.size,
    });
  }

  // info 关闭所有预热实例
  // info 遍历池中所有条目，逐一释放资源后清空池
  closeAll(): void {
    const signatures = Array.from(this.pool.keys());

    for (const signature of signatures) {
      const entry = this.pool.get(signature);
      if (entry?.queryInstance) {
        try {
          entry.queryInstance.return?.();
        } catch (error) {
          // info 单个实例关闭失败不影响其他实例
          logger.warn('[ClaudeCodeWarmQueryManager] 批量关闭时单个实例失败', {
            signature,
            error,
          });
        }
      }
    }

    const closedCount = this.pool.size;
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

// info 根据关键 Options 字段生成预热签名
// info 提取影响会话行为的关键字段并序列化
// info 剥离不可序列化字段（canUseTool / hooks / abortController）避免循环引用
export function createClaudeCodeWarmQuerySignature(options: Options): string {
  // info 提取签名用的关键字段
  const signaturePayload = {
    cwd: options.cwd,
    model: options.model,
    permissionMode: options.permissionMode,
    // info systemPrompt 截取前 100 字符，避免签名过长
    systemPrompt: truncateSystemPromptForSignature(options.systemPrompt),
    maxTurns: options.maxTurns,
  };

  return JSON.stringify(signaturePayload);
}

// info 截取 systemPrompt 用于签名
// info 支持 string / string[] / preset 对象三种形态
function truncateSystemPromptForSignature(
  systemPrompt: Options['systemPrompt'],
): string {
  if (!systemPrompt) {
    return '';
  }

  let text: string;

  if (typeof systemPrompt === 'string') {
    text = systemPrompt;
  } else if (Array.isArray(systemPrompt)) {
    text = systemPrompt.join('\n');
  } else {
    // info preset 类型：仅取 append 字段参与签名
    text = (systemPrompt as { append?: string }).append ?? '';
  }

  // info 截取前 100 字符
  return text.length > SYSTEM_PROMPT_SIGNATURE_LIMIT
    ? text.slice(0, SYSTEM_PROMPT_SIGNATURE_LIMIT)
    : text;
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
