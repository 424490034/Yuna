// info API Key 轮转器
// info 支持 round-robin 轮转和会话亲和（同一会话优先复用上次的 key）
// info 当 key 失败时自动切换到下一个，并通过 LRU 策略管理会话亲和映射

// info 会话亲和映射的最大容量（超过时淘汰最旧条目）
export const MAX_SESSION_AFFINITY_ENTRIES = 100;

// info API Key 轮转状态
export interface ApiKeyRotationState {
  // info 可用 key 列表（已过滤空值并去重）
  keys: string[];
  // info 当前 round-robin 指针（指向下次选择的 key 索引）
  currentIndex: number;
  // info 会话亲和映射（sessionId -> key 索引），按插入顺序维护 LRU
  sessionAffinity: Map<string, number>;
}

// info API Key 轮转器接口
export interface ApiKeyRotator {
  // info 获取下一个 key
  // info 传入 sessionId 时优先返回会话亲和的 key，否则 round-robin 选择
  getNextKey(sessionId?: string): string;
  // info 标记 key 失败
  // info 清除绑定该 key 的会话亲和记录，并推进指针到下一个 key
  markKeyFailed(key: string): void;
  // info 获取当前轮转状态（用于调试和测试）
  getState(): ApiKeyRotationState;
}

// info 创建 API Key 轮转器
// info 传入空数组或全空 key 时返回不可用轮转器（getNextKey 返回空字符串）
export function createApiKeyRotator(keys: string[]): ApiKeyRotator {
  // info 过滤空字符串和空白 key，去重保持顺序
  const validKeys = filterValidKeys(keys);

  // info 初始化轮转状态
  const state: ApiKeyRotationState = {
    keys: validKeys,
    currentIndex: 0,
    sessionAffinity: new Map<string, number>(),
  };

  // info 获取下一个 key
  const getNextKey = (sessionId?: string): string => {
    // info 无可用 key 时返回空字符串
    if (state.keys.length === 0) {
      return '';
    }

    // info 单 key 不轮转，直接返回
    if (state.keys.length === 1) {
      if (sessionId) {
        touchSessionAffinity(state, sessionId, 0);
      }
      return state.keys[0];
    }

    // info 会话亲和：有 sessionId 且已有记录时返回上次的 key
    if (sessionId && state.sessionAffinity.has(sessionId)) {
      const affinityIndex = state.sessionAffinity.get(sessionId);
      if (affinityIndex !== undefined && affinityIndex < state.keys.length) {
        // info 刷新 LRU 顺序（删除后重新插入到末尾）
        touchSessionAffinity(state, sessionId, affinityIndex);
        return state.keys[affinityIndex];
      }
    }

    // info round-robin 选择当前指针指向的 key
    const selectedIndex = state.currentIndex;
    // info 推进指针到下一个位置
    state.currentIndex = (selectedIndex + 1) % state.keys.length;

    // info 记录会话亲和
    if (sessionId) {
      touchSessionAffinity(state, sessionId, selectedIndex);
    }

    return state.keys[selectedIndex];
  };

  // info 标记 key 失败
  const markKeyFailed = (key: string): void => {
    const failedIndex = state.keys.indexOf(key);
    if (failedIndex === -1) {
      return;
    }

    // info 清除绑定到失败 key 的会话亲和记录
    purgeSessionAffinityByKeyIndex(state, failedIndex);

    // info 推进指针到失败 key 的下一个位置，使下次调用跳过失败的 key
    state.currentIndex = (failedIndex + 1) % state.keys.length;
  };

  return {
    getNextKey,
    markKeyFailed,
    getState: () => state,
  };
}

// info 过滤并去重 key 列表
// info 移除空字符串、空白 key 和重复项，保持原始顺序
function filterValidKeys(keys: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const key of keys) {
    if (typeof key !== 'string') {
      continue;
    }
    const trimmed = key.trim();
    if (trimmed.length === 0) {
      continue;
    }
    if (seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    result.push(trimmed);
  }

  return result;
}

// info 刷新会话亲和记录的 LRU 顺序
// info 已存在的 sessionId 先删除再插入，使其成为最新条目
// info 超过最大容量时淘汰最旧条目
function touchSessionAffinity(
  state: ApiKeyRotationState,
  sessionId: string,
  keyIndex: number,
): void {
  // info 先删除已有记录（刷新 LRU 顺序）
  state.sessionAffinity.delete(sessionId);

  // info LRU 淘汰：容量达到上限时删除最旧条目（Map 迭代按插入顺序）
  while (state.sessionAffinity.size >= MAX_SESSION_AFFINITY_ENTRIES) {
    const oldestKey = state.sessionAffinity.keys().next().value;
    if (oldestKey === undefined) {
      break;
    }
    state.sessionAffinity.delete(oldestKey);
  }

  // info 插入到末尾（成为最新条目）
  state.sessionAffinity.set(sessionId, keyIndex);
}

// info 清除绑定到指定 key 索引的所有会话亲和记录
// info 使这些会话在下次请求时重新分配 key
function purgeSessionAffinityByKeyIndex(
  state: ApiKeyRotationState,
  keyIndex: number,
): void {
  // info 收集需要清除的 sessionId（避免迭代时修改 Map）
  const sessionsToPurge: string[] = [];

  for (const [sessionId, index] of state.sessionAffinity) {
    if (index === keyIndex) {
      sessionsToPurge.push(sessionId);
    }
  }

  // info 统一删除
  for (const sessionId of sessionsToPurge) {
    state.sessionAffinity.delete(sessionId);
  }
}
