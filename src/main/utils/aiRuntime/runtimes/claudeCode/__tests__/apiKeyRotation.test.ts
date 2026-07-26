/**
 * @jest-environment node
 */
// info apiKeyRotation 单元测试
// info 测试 round-robin 轮转、会话亲和、key 失败切换、LRU 淘汰

import {
  createApiKeyRotator,
  MAX_SESSION_AFFINITY_ENTRIES,
} from '../apiKeyRotation';

// info AC-01: 单 key 不轮转
describe('单 key 不轮转', () => {
  // info 测试用例 1: 单 key 始终返回同一个 key
  it('只有一个 key 时始终返回该 key', () => {
    const rotator = createApiKeyRotator(['sk-single']);
    expect(rotator.getNextKey()).toBe('sk-single');
    expect(rotator.getNextKey()).toBe('sk-single');
    expect(rotator.getNextKey()).toBe('sk-single');
  });

  // info 测试用例 2: 单 key 传入 sessionId 仍返回同一 key
  it('单 key 传入 sessionId 时仍返回该 key', () => {
    const rotator = createApiKeyRotator(['sk-single']);
    expect(rotator.getNextKey('session-1')).toBe('sk-single');
    expect(rotator.getNextKey('session-1')).toBe('sk-single');
  });
});

// info AC-02: 多 key round-robin 轮转
describe('多 key round-robin 轮转', () => {
  // info 测试用例 1: 无 sessionId 时按顺序轮转
  it('无 sessionId 时按顺序轮转 key', () => {
    const rotator = createApiKeyRotator(['sk-a', 'sk-b', 'sk-c']);
    expect(rotator.getNextKey()).toBe('sk-a');
    expect(rotator.getNextKey()).toBe('sk-b');
    expect(rotator.getNextKey()).toBe('sk-c');
    // info 轮转一圈后回到第一个 key
    expect(rotator.getNextKey()).toBe('sk-a');
  });

  // info 测试用例 2: 两个 key 交替轮转
  it('两个 key 交替轮转', () => {
    const rotator = createApiKeyRotator(['sk-1', 'sk-2']);
    expect(rotator.getNextKey()).toBe('sk-1');
    expect(rotator.getNextKey()).toBe('sk-2');
    expect(rotator.getNextKey()).toBe('sk-1');
    expect(rotator.getNextKey()).toBe('sk-2');
  });

  // info 测试用例 3: 过滤空值和重复 key
  it('过滤空字符串、空白和重复 key', () => {
    const rotator = createApiKeyRotator(['sk-a', '', '  ', 'sk-a', 'sk-b']);
    const state = rotator.getState();
    expect(state.keys).toEqual(['sk-a', 'sk-b']);
  });

  // info 测试用例 4: 空数组返回空字符串
  it('空数组时 getNextKey 返回空字符串', () => {
    const rotator = createApiKeyRotator([]);
    expect(rotator.getNextKey()).toBe('');
  });

  // info 测试用例 5: 全空 key 数组返回空字符串
  it('全空 key 数组时 getNextKey 返回空字符串', () => {
    const rotator = createApiKeyRotator(['', '  ', undefined as unknown as string]);
    expect(rotator.getNextKey()).toBe('');
  });
});

// info AC-03: 会话亲和
describe('会话亲和', () => {
  // info 测试用例 1: 同一 sessionId 返回相同 key
  it('同一 sessionId 多次调用返回相同 key', () => {
    const rotator = createApiKeyRotator(['sk-a', 'sk-b', 'sk-c']);
    // info 首次调用为 session-1 分配 key
    const firstKey = rotator.getNextKey('session-1');
    // info 后续调用 session-1 应返回相同的 key
    expect(rotator.getNextKey('session-1')).toBe(firstKey);
    expect(rotator.getNextKey('session-1')).toBe(firstKey);
  });

  // info 测试用例 2: 不同 sessionId 分配不同 key
  it('不同 sessionId 轮转分配不同 key', () => {
    const rotator = createApiKeyRotator(['sk-a', 'sk-b', 'sk-c']);
    const key1 = rotator.getNextKey('session-1');
    const key2 = rotator.getNextKey('session-2');
    const key3 = rotator.getNextKey('session-3');
    // info 三个不同会话应分配到三个不同的 key
    expect(new Set([key1, key2, key3]).size).toBe(3);
    // info 各会话后续调用保持亲和
    expect(rotator.getNextKey('session-1')).toBe(key1);
    expect(rotator.getNextKey('session-2')).toBe(key2);
    expect(rotator.getNextKey('session-3')).toBe(key3);
  });

  // info 测试用例 3: 无 sessionId 不影响会话亲和
  it('无 sessionId 调用不创建亲和记录', () => {
    const rotator = createApiKeyRotator(['sk-a', 'sk-b']);
    rotator.getNextKey();
    rotator.getNextKey();
    // info 无 sessionId 调用不应在 sessionAffinity 中创建记录
    expect(rotator.getState().sessionAffinity.size).toBe(0);
  });

  // info 测试用例 4: 会话亲和刷新 LRU 顺序
  it('重复访问同一 sessionId 刷新 LRU 顺序', () => {
    const rotator = createApiKeyRotator(['sk-a', 'sk-b']);
    rotator.getNextKey('session-1');
    rotator.getNextKey('session-2');
    // info 再次访问 session-1 使其成为最新
    rotator.getNextKey('session-1');
    const state = rotator.getState();
    // info session-2 应在 session-1 之前（更旧）
    const keys = Array.from(state.sessionAffinity.keys());
    expect(keys[0]).toBe('session-2');
    expect(keys[1]).toBe('session-1');
  });
});

// info AC-04: key 失败自动切换
describe('key 失败自动切换', () => {
  // info 测试用例 1: markKeyFailed 后下次跳过失败的 key
  it('markKeyFailed 后下次调用跳过失败的 key', () => {
    const rotator = createApiKeyRotator(['sk-a', 'sk-b', 'sk-c']);
    // info 消耗 sk-a
    expect(rotator.getNextKey()).toBe('sk-a');
    // info 标记 sk-a 失败
    rotator.markKeyFailed('sk-a');
    // info 下次调用应跳过 sk-a，返回 sk-b
    expect(rotator.getNextKey()).toBe('sk-b');
  });

  // info 测试用例 2: markKeyFailed 清除绑定到失败 key 的会话亲和
  it('markKeyFailed 清除绑定到失败 key 的会话亲和', () => {
    const rotator = createApiKeyRotator(['sk-a', 'sk-b', 'sk-c']);
    // info 为 session-1 分配 key
    const key1 = rotator.getNextKey('session-1');
    expect(key1).toBe('sk-a');
    // info session-1 亲和到 sk-a
    expect(rotator.getNextKey('session-1')).toBe('sk-a');
    // info 标记 sk-a 失败
    rotator.markKeyFailed('sk-a');
    // info session-1 的亲和记录应被清除，重新分配
    const newKey = rotator.getNextKey('session-1');
    expect(newKey).not.toBe('sk-a');
  });

  // info 测试用例 3: markKeyFailed 未知 key 不影响状态
  it('markKeyFailed 未知 key 不影响状态', () => {
    const rotator = createApiKeyRotator(['sk-a', 'sk-b']);
    rotator.getNextKey();
    const stateBefore = { ...rotator.getState() };
    rotator.markKeyFailed('sk-unknown');
    const stateAfter = rotator.getState();
    expect(stateAfter.currentIndex).toBe(stateBefore.currentIndex);
    expect(stateAfter.sessionAffinity.size).toBe(stateBefore.sessionAffinity.size);
  });

  // info 测试用例 4: 所有 key 失败后仍可继续轮转
  it('所有 key 依次失败后仍可继续轮转', () => {
    const rotator = createApiKeyRotator(['sk-a', 'sk-b']);
    expect(rotator.getNextKey()).toBe('sk-a');
    rotator.markKeyFailed('sk-a');
    expect(rotator.getNextKey()).toBe('sk-b');
    rotator.markKeyFailed('sk-b');
    // info 所有 key 都标记失败后，轮转继续（不永久排除）
    const key = rotator.getNextKey();
    expect(['sk-a', 'sk-b']).toContain(key);
  });
});

// info AC-05: LRU 淘汰
describe('LRU 淘汰', () => {
  // info 测试用例 1: 超过最大容量时淘汰最旧会话
  it('超过最大容量时淘汰最旧会话', () => {
    const rotator = createApiKeyRotator(['sk-a', 'sk-b']);
    // info 填满到最大容量
    for (let i = 0; i < MAX_SESSION_AFFINITY_ENTRIES; i++) {
      rotator.getNextKey(`session-${i}`);
    }
    expect(rotator.getState().sessionAffinity.size).toBe(MAX_SESSION_AFFINITY_ENTRIES);
    // info 添加一个新会话，应淘汰最旧的 session-0
    rotator.getNextKey('session-new');
    expect(rotator.getState().sessionAffinity.size).toBe(MAX_SESSION_AFFINITY_ENTRIES);
    // info session-0 应已被淘汰
    expect(rotator.getState().sessionAffinity.has('session-0')).toBe(false);
    // info session-new 应存在
    expect(rotator.getState().sessionAffinity.has('session-new')).toBe(true);
  });

  // info 测试用例 2: LRU 淘汰后旧会话重新分配新 key
  it('LRU 淘汰后旧会话重新分配新 key', () => {
    const rotator = createApiKeyRotator(['sk-a', 'sk-b']);
    // info 为 session-1 分配 key
    rotator.getNextKey('session-1');
    // info 填满 LRU 直到 session-1 被淘汰
    for (let i = 0; i < MAX_SESSION_AFFINITY_ENTRIES; i++) {
      rotator.getNextKey(`filler-${i}`);
    }
    // info session-1 应已被淘汰
    expect(rotator.getState().sessionAffinity.has('session-1')).toBe(false);
    // info 再次访问 session-1，应重新分配 key
    const newKey = rotator.getNextKey('session-1');
    expect(typeof newKey).toBe('string');
    expect(newKey.length).toBeGreaterThan(0);
  });

  // info 测试用例 3: 访问已有会话刷新其 LRU 位置避免被淘汰
  it('访问已有会话刷新其 LRU 位置避免被淘汰', () => {
    const rotator = createApiKeyRotator(['sk-a', 'sk-b']);
    // info 为 session-keep 分配 key
    rotator.getNextKey('session-keep');
    // info 添加接近最大容量的其他会话
    for (let i = 0; i < MAX_SESSION_AFFINITY_ENTRIES - 1; i++) {
      rotator.getNextKey(`filler-${i}`);
    }
    // info 此时 session-keep 应在 LRU 最旧位置
    expect(rotator.getState().sessionAffinity.has('session-keep')).toBe(true);
    // info 刷新 session-keep 的 LRU 位置
    rotator.getNextKey('session-keep');
    // info 再添加一个新会话，应淘汰 filler-0 而非 session-keep
    rotator.getNextKey('session-new');
    expect(rotator.getState().sessionAffinity.has('session-keep')).toBe(true);
    expect(rotator.getState().sessionAffinity.has('filler-0')).toBe(false);
  });
});
