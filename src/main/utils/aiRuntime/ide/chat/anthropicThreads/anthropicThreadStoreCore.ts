/**
 * anthropicThreadStoreCore — message-threads 会话链持久化
 *
 * 复用 IDE 进程级 electron-store 单例模式（globalThis 挂载，跨 chunk 唯一）。
 * 读取时严格校验：损坏状态直接丢弃并重建，绝不让异常向上传播。
 */

import Store from 'electron-store';
import type { AnthropicThreadChain, AnthropicThreadChainStore } from './anthropicThreadTypes';

/** globalThis 挂载键（跨 chunk 定位共享实例） */
export const ANTHROPIC_THREAD_STORE_GLOBAL_KEY = '__yuna_anthropic_thread_store__';

/** 存储文件名 */
export const ANTHROPIC_THREAD_STORE_NAME = 'yuna-anthropic-threads';

/** 会话链保留上限（超出按锚点时间淘汰最旧） */
const MAX_CHAINS = 64;

/** 会话链最长保留时长（24 小时） */
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** globalThis 容器形状 */
interface ThreadStoreGlobalContainer {
  [ANTHROPIC_THREAD_STORE_GLOBAL_KEY]?: Store<Record<string, unknown>>;
}

/** 读取或创建进程级存储单例 */
function getThreadStore(): Store<Record<string, unknown>> {
  const container = globalThis as unknown as ThreadStoreGlobalContainer;
  if (!container[ANTHROPIC_THREAD_STORE_GLOBAL_KEY]) {
    container[ANTHROPIC_THREAD_STORE_GLOBAL_KEY] = new Store<Record<string, unknown>>({
      name: ANTHROPIC_THREAD_STORE_NAME,
    });
  }
  return container[ANTHROPIC_THREAD_STORE_GLOBAL_KEY];
}

/** 持久化后端（测试可注入内存实现） */
export interface AnthropicThreadStateBackend {
  /** 读取原始值 */
  read(key: string): unknown;
  /** 写入原始值 */
  write(key: string, value: unknown): void;
  /** 删除键 */
  remove(key: string): void;
  /** 全量快照（清理淘汰用） */
  snapshot(): Record<string, unknown>;
}

/** 默认 electron-store 后端 */
export function createElectronThreadStateBackend(): AnthropicThreadStateBackend {
  return {
    read: (key) => getThreadStore().get(key),
    write: (key, value) => getThreadStore().set(key, value),
    remove: (key) => getThreadStore().delete(key),
    snapshot: () => {
      const stored = getThreadStore().store;
      return stored && typeof stored === 'object' ? stored : {};
    },
  };
}

/** 内存后端（测试与会话内替代） */
export function createMemoryThreadStateBackend(
  initial?: Record<string, unknown>,
): AnthropicThreadStateBackend {
  const map = new Map<string, unknown>(Object.entries(initial ?? {}));
  return {
    read: (key) => map.get(key),
    write: (key, value) => {
      map.set(key, value);
    },
    remove: (key) => {
      map.delete(key);
    },
    snapshot: () => Object.fromEntries(map.entries()),
  };
}

/** 锚点类型别名（链内非空锚点） */
type ThreadAnchor = NonNullable<AnthropicThreadChain['anchor']>;

/** 解析锚点（形状非法返回 undefined） */
function parseAnchor(raw: unknown): ThreadAnchor | undefined {
  if (!raw || typeof raw !== 'object') {
    return undefined;
  }
  const anchor = raw as Record<string, unknown>;
  if (typeof anchor.messageId !== 'string' || !anchor.messageId) {
    return undefined;
  }
  if (!Array.isArray(anchor.messages) || typeof anchor.storedAt !== 'number') {
    return undefined;
  }
  const messagesValid = anchor.messages.every(
    (message) =>
      typeof message === 'object' &&
      message !== null &&
      typeof (message as { role?: unknown }).role === 'string' &&
      'content' in (message as Record<string, unknown>),
  );
  if (!messagesValid || !anchor.fingerprint || typeof anchor.fingerprint !== 'object') {
    return undefined;
  }
  return {
    messageId: anchor.messageId,
    messages: anchor.messages as ThreadAnchor['messages'],
    fingerprint: anchor.fingerprint as ThreadAnchor['fingerprint'],
    storedAt: anchor.storedAt,
  };
}

/** 解析会话链（形状非法返回 undefined） */
export function parseAnthropicThreadChain(raw: unknown): AnthropicThreadChain | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  const chain = raw as Record<string, unknown>;
  if (typeof chain.disabled !== 'boolean') {
    return undefined;
  }
  const refusedContinues =
    typeof chain.refusedContinues === 'number' && Number.isFinite(chain.refusedContinues)
      ? Math.max(0, Math.floor(chain.refusedContinues))
      : 0;
  const anchor = chain.anchor === undefined ? undefined : parseAnchor(chain.anchor);
  if (chain.anchor !== undefined && !anchor) {
    return undefined;
  }
  return { disabled: chain.disabled, refusedContinues, ...(anchor ? { anchor } : {}) };
}

/** 淘汰过期与超限会话链（锚点时间越旧越先淘汰） */
function pruneChains(backend: AnthropicThreadStateBackend, now: number): void {
  const entries = Object.entries(backend.snapshot());
  const survivors: Array<{ key: string; storedAt: number }> = [];
  for (const [key, value] of entries) {
    const chain = parseAnthropicThreadChain(value);
    const storedAt = chain?.anchor?.storedAt ?? 0;
    if (!chain || (storedAt > 0 && now - storedAt > MAX_AGE_MS)) {
      backend.remove(key);
      continue;
    }
    survivors.push({ key, storedAt });
  }
  if (survivors.length <= MAX_CHAINS) {
    return;
  }
  survivors.sort((a, b) => a.storedAt - b.storedAt);
  for (const entry of survivors.slice(0, survivors.length - MAX_CHAINS)) {
    backend.remove(entry.key);
  }
}

/** 创建会话链存储（默认落盘；测试注入内存后端） */
export function createAnthropicThreadChainStore(options?: {
  backend?: AnthropicThreadStateBackend;
  now?: () => number;
}): AnthropicThreadChainStore {
  const backend = options?.backend ?? createElectronThreadStateBackend();
  const now = options?.now ?? Date.now;
  return {
    read: (key) => {
      const chain = parseAnthropicThreadChain(backend.read(key));
      if (!chain) {
        // info 损坏/缺失状态安全丢弃，下一请求按 create 重建
        backend.remove(key);
        return undefined;
      }
      return chain;
    },
    write: (key, chain) => {
      pruneChains(backend, now());
      backend.write(key, chain);
    },
  };
}
