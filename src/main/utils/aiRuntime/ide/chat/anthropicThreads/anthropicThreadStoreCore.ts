/**
 * anthropicThreadStoreCore — message-threads 会话链持久化
 *
 * 复用 IDE 进程级 electron-store 单例模式（globalThis 挂载，跨 chunk 唯一）。
 * 读取时严格校验：损坏状态直接丢弃并重建，绝不让异常向上传播。
 */

import { isMainThread } from 'node:worker_threads';
import Store from 'electron-store';
import type { AnthropicThreadChain, AnthropicThreadChainStore } from './anthropicThreadTypes';

/** globalThis 挂载键（跨 chunk 定位共享实例） */
export const ANTHROPIC_THREAD_STORE_GLOBAL_KEY = '__yuna_anthropic_thread_store__';

/** worker 无注入目录时的内存后端挂载键（禁止回落 cwd） */
export const ANTHROPIC_THREAD_MEMORY_GLOBAL_KEY = '__yuna_anthropic_thread_memory__';

/** 线程存储目录环境变量（优先级最高） */
export const ANTHROPIC_THREAD_STORE_DIR_ENV = 'YUNA_ANTHROPIC_THREAD_STORE_DIR';

/** 应用 userData 环境变量（worker 启动参数注入） */
export const ANTHROPIC_USER_DATA_DIR_ENV = 'YUNA_USER_DATA_DIR';

/** 存储文件名 */
export const ANTHROPIC_THREAD_STORE_NAME = 'yuna-anthropic-threads';

/** 会话链保留上限（超出按锚点时间淘汰最旧） */
const MAX_CHAINS = 64;

/** 会话链最长保留时长（24 小时） */
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** globalThis 容器形状 */
interface ThreadStoreGlobalContainer {
  [key: string]: Store<Record<string, unknown>> | undefined;
}

/**
 * 解析线程存储目录：专用目录变量优先，其次 worker 注入的 userData。
 * @param env 环境变量快照（测试注入）
 * @returns 绝对目录（未注入返回 undefined，绝不回退 cwd）
 */
export function resolveAnthropicThreadStoreDir(
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  const dedicated = env[ANTHROPIC_THREAD_STORE_DIR_ENV]?.trim();
  if (dedicated) {
    return dedicated;
  }
  const userData = env[ANTHROPIC_USER_DATA_DIR_ENV]?.trim();
  return userData ? userData : undefined;
}

/** 构造 electron-store 选项（注入目录存在时显式指定 cwd，禁止回落 cwd） */
export function buildElectronThreadStoreOptions(storeDir?: string): {
  name: string;
  cwd?: string;
} {
  return {
    name: ANTHROPIC_THREAD_STORE_NAME,
    ...(storeDir ? { cwd: storeDir } : {}),
  };
}

/** 读取或创建进程级存储单例（按目录分桶，避免不同注入目录复用同一实例） */
function getThreadStore(storeDir?: string): Store<Record<string, unknown>> {
  const container = globalThis as unknown as ThreadStoreGlobalContainer;
  const globalKey = storeDir
    ? `${ANTHROPIC_THREAD_STORE_GLOBAL_KEY}:${storeDir}`
    : ANTHROPIC_THREAD_STORE_GLOBAL_KEY;
  if (!container[globalKey]) {
    container[globalKey] = new Store<Record<string, unknown>>(
      buildElectronThreadStoreOptions(storeDir),
    );
  }
  return container[globalKey];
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

/** 默认 electron-store 后端（storeDir 缺省读注入环境，存在时优先落该目录） */
export function createElectronThreadStateBackend(options?: {
  storeDir?: string;
}): AnthropicThreadStateBackend {
  const storeDir = options?.storeDir ?? resolveAnthropicThreadStoreDir();
  return {
    read: (key) => getThreadStore(storeDir).get(key),
    write: (key, value) => getThreadStore(storeDir).set(key, value),
    remove: (key) => getThreadStore(storeDir).delete(key),
    snapshot: () => {
      const stored = getThreadStore(storeDir).store;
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

/** worker 无注入目录时的进程级内存后端（避免 electron-store 回落 cwd） */
function getMemoryFallbackBackend(): AnthropicThreadStateBackend {
  const container = globalThis as unknown as {
    [ANTHROPIC_THREAD_MEMORY_GLOBAL_KEY]?: AnthropicThreadStateBackend;
  };
  if (!container[ANTHROPIC_THREAD_MEMORY_GLOBAL_KEY]) {
    container[ANTHROPIC_THREAD_MEMORY_GLOBAL_KEY] = createMemoryThreadStateBackend();
  }
  return container[ANTHROPIC_THREAD_MEMORY_GLOBAL_KEY];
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

/** 创建会话链存储（默认落盘；测试注入内存后端或显式目录） */
export function createAnthropicThreadChainStore(options?: {
  backend?: AnthropicThreadStateBackend;
  now?: () => number;
  storeDir?: string;
}): AnthropicThreadChainStore {
  const storeDir = options?.storeDir ?? resolveAnthropicThreadStoreDir();
  const backend =
    options?.backend ??
    // info worker 未注入目录时用内存后端，禁止 electron-store 回落 cwd
    (storeDir === undefined && !isMainThread
      ? getMemoryFallbackBackend()
      : createElectronThreadStateBackend({ ...(storeDir ? { storeDir } : {}) }));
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
