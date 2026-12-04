// info 记忆运行时门面：按设置解析后端并转发操作（P3.3）
import { resolveMemoryBackend } from './resolveMemoryBackend';
import {
  isGlobalMemoryScopeAvailable,
  resolveMemoryWriteScope,
} from './memoryGlobalScopeCore';
import type {
  MemoryBackend,
  MemoryBackendOperationContext,
  MemoryBackendSaveInput,
  MemoryBackendSaveResult,
  MemoryBackendSearchOptions,
  MemoryBackendSearchResult,
  MemoryBackendStartOptions,
  MemoryBackendStatus,
  MemoryPromptPreparation,
} from './memoryBackendTypes';

// info 记忆运行时门面（单一后端实例；操作按能力转发）
export class MemoryRuntimeCore {
  // info 已解析后端
  private readonly backend: MemoryBackend;

  // info 设置快照（写入作用域门控数据源）
  private readonly settings?: Record<string, unknown>;

  // info 子代理深度（start 注入；提示构建时转交后端）
  private taskDepth = 0;

  constructor(settings?: Record<string, unknown>) {
    this.settings = settings;
    this.backend = resolveMemoryBackend(settings);
  }

  // info 当前后端 id
  get id(): string {
    return this.backend.id;
  }

  // info 暴露后端实例（需要后端特有钩子时）
  backendRef(): MemoryBackend {
    return this.backend;
  }

  // info 系统提示追加段（沿用位置参数调用；子代理深度取 start 注入值）
  buildDeveloperInstructions(
    agentDir: string,
    cwd: string,
    settings?: Record<string, unknown>,
  ): Promise<string | undefined> {
    return this.backend.buildDeveloperInstructions({
      agentDir,
      cwd,
      ...(settings ? { settings } : {}),
      taskDepth: this.taskDepth,
    });
  }

  // info 启动后端（有状态生命周期：注入 cwd/设置/子代理深度供钩子读取）
  start(options: MemoryBackendStartOptions): void | Promise<void> {
    this.taskDepth = options.taskDepth ?? 0;
    return this.backend.start(options);
  }

  // info 轮首提示注入钩子（后端未实现时返回 undefined）
  prepareFirstTurnPrompt(input: {
    promptText: string;
    signal?: AbortSignal;
  }): Promise<MemoryPromptPreparation | undefined> {
    return this.backend.beforeAgentStartPrompt
      ? this.backend.beforeAgentStartPrompt(input)
      : Promise.resolve(undefined);
  }

  // info 压缩前拼接记忆上下文（后端未实现时返回 undefined；signal 随压缩取消）
  preCompactionContext(messages: readonly string[], signal?: AbortSignal): Promise<string | undefined> {
    return this.backend.preCompactionContext
      ? this.backend.preCompactionContext(messages, signal)
      : Promise.resolve(undefined);
  }

  // info 清空持久化状态
  clear(agentDir: string, cwd: string): Promise<void> {
    return this.backend.clear(agentDir, cwd);
  }

  // info 立即固化
  enqueue(agentDir: string, cwd: string): Promise<void> {
    return this.backend.enqueue(agentDir, cwd);
  }

  // info 结构化状态（不支持时回落基础常量）
  status(context: MemoryBackendOperationContext): Promise<MemoryBackendStatus> {
    if (this.backend.status) {
      return this.backend.status(context);
    }
    return Promise.resolve({
      backend: this.backend.id,
      active: this.backend.id !== 'off',
      writable: false,
      searchable: false,
    });
  }

  // info 显式检索（不支持时回落空结果）
  search(
    context: MemoryBackendOperationContext,
    query: string,
    options?: MemoryBackendSearchOptions,
  ): Promise<MemoryBackendSearchResult> {
    if (this.backend.search) {
      return this.backend.search(context, query, options);
    }
    return Promise.resolve({ backend: this.backend.id, query, count: 0, items: [] });
  }

  // info 当前设置下是否开放 global 记忆写入（面板/工具据此展示选项）
  supportsGlobalScope(): boolean {
    return isGlobalMemoryScopeAvailable(this.settings);
  }

  // info 显式保存（未开通 global 时拒收 global；不支持保存的后端回落空结果）
  save(context: MemoryBackendOperationContext, input: MemoryBackendSaveInput): Promise<MemoryBackendSaveResult> {
    const resolved = resolveMemoryWriteScope({
      settings: this.settings,
      ...(input.scope ? { requested: input.scope } : {}),
    });
    if (!resolved.ok) {
      return Promise.reject(new Error(resolved.error));
    }
    if (this.backend.save) {
      return this.backend.save(context, { ...input, scope: resolved.scope });
    }
    return Promise.resolve({ backend: this.backend.id, stored: 0 });
  }
}

// info 持久化 recall 缓存（key → 稳定字节串；供 prompt 前缀缓存跨轮复用）
const persistedRecall = new Map<string, string>();

// info 写入持久化 recall（覆盖同 key；内容按调用方给定字节串原样保存）
export function persistRecall(key: string, content: string): void {
  persistedRecall.set(key, content);
}

// info 读取持久化 recall（同一 key 恒返回同一字节串；未命中 undefined）
export function findPersistedRecall(key: string): string | undefined {
  return persistedRecall.get(key);
}

// info 清空持久化 recall（线程删除/后端切换联动）
export function clearPersistedRecall(): void {
  persistedRecall.clear();
}

// info 经代际门提交 recall：仅当准备当前代提交成功才落库（旧代/重复提交拒绝写入）
export function commitRecall(key: string, preparation: MemoryPromptPreparation, content: string): boolean {
  if (!preparation.commit()) {
    return false;
  }
  persistRecall(key, content);
  return true;
}

// info 固定前缀 token 正则（sk-/ghp_/xoxb- 等常见密钥前缀）
const PREFIX_TOKEN_RE = /\b(?:sk|pk|ghp|gho|ghs|xox[baprs])[-_][A-Za-z0-9_-]{8,}\b/g;

// info JWT 三段式正则
const JWT_RE = /\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\b/g;

// info 关键词键值正则（apiKey/password/secret/token 等）
const KEYWORD_VALUE_RE =
  /\b(api[-_]?key|password|passwd|secret|access[-_]?token|token)\b(\s*[:=]\s*)("?)([^\s"']{4,})\3/gi;

// info 跨后端脱敏：固定前缀 token + JWT + 关键词键值（保留键名，值替换为占位）
export function redactMemoryTextFields(text: string): string {
  return text
    .replace(PREFIX_TOKEN_RE, '[redacted-token]')
    .replace(JWT_RE, '[redacted-jwt]')
    .replace(KEYWORD_VALUE_RE, (_match, key: string, sep: string) => `${key}${sep}[redacted]`);
}

