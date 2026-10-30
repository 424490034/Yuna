// info AgentManager 线程绑定存储：agentId → yuna threadId，跨重启复用同一会话

// info 绑定表本地存储键
export const AGENT_THREAD_MAP_STORAGE_KEY = 'yuanx:agent-thread-map';

// info 绑定表（只读视图）
export type AgentThreadMap = Readonly<Record<string, string>>;

// info 归一化绑定表：仅保留非空字符串值，解析失败返回空表
function normalizeThreadMap(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }
  const map: Record<string, string> = {};
  for (const [agentId, threadId] of Object.entries(value as Record<string, unknown>)) {
    if (typeof threadId === 'string' && threadId.length > 0) {
      map[agentId] = threadId;
    }
  }
  return map;
}

// info 读取绑定表（存储损坏时降级为空表，不影响页面可用）
export function readAgentThreadMap(): AgentThreadMap {
  try {
    const raw = window.localStorage.getItem(AGENT_THREAD_MAP_STORAGE_KEY);
    if (!raw) {
      return {};
    }
    return normalizeThreadMap(JSON.parse(raw) as unknown);
  } catch {
    return {};
  }
}

// info 读取指定 Agent 绑定的线程 id
export function readAgentThreadId(agentId: string): string | null {
  const map = readAgentThreadMap();
  return map[agentId] ?? null;
}

// info 写入 Agent 与线程绑定（覆盖同 Agent 旧绑定）
export function writeAgentThreadMapping(agentId: string, threadId: string): void {
  try {
    const map = { ...readAgentThreadMap(), [agentId]: threadId };
    window.localStorage.setItem(AGENT_THREAD_MAP_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // info 存储不可写时保留内存行为，下次发送仍可继续使用当前线程
  }
}

// info 读取 threads:create 返回的线程 id
export function readCreatedThreadId(value: unknown): string | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const id = (value as { id?: unknown }).id;
  return typeof id === 'string' && id.length > 0 ? id : null;
}

// info 判断线程列表是否仍包含绑定线程（线程被删除后需重新建会）
export function hasThreadId(
  threads: ReadonlyArray<{ id?: unknown }>,
  threadId: string,
): boolean {
  return threads.some((thread) => thread.id === threadId);
}
