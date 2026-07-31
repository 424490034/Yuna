// info branch 工具函数单元测试
import type {
  BranchMessage,
} from '../branch';
import {
  flattenBranchMessages,
  buildSiblingsMap,
} from '../branch';
import { branchWithoutIds } from '../../hooks/useTopicMessagesCache';

// info 本地 PersistentMessage 接口（避免 @main 路径别名导致 tsc 报错）
// info 注意：parentId/siblingsGroupId/modelId 必须与 @main/.../types 完全一致（无 null 联合）
interface PersistentMessage {
  id: string;
  topicId: string;
  parentId?: string;
  siblingsGroupId?: string;
  isActiveBranch?: number;
  role: 'user' | 'assistant' | 'system';
  content: string;
  status: 'pending' | 'complete' | 'error' | 'aborted';
  modelId?: string;
  createdAt: number;
  updatedAt?: number;
}

// info 测试消息工厂
function createMessage(overrides: Partial<PersistentMessage> = {}): PersistentMessage {
  return {
    id: 'msg-1',
    topicId: 'topic-1',
    role: 'user',
    content: 'Hello',
    status: 'complete',
    createdAt: 1000,
    ...overrides,
  };
}

// info 创建 BranchMessage 辅助函数
function createBranchMessage(
  messageOverrides: Partial<PersistentMessage> = {},
  siblingsGroup?: PersistentMessage[],
): BranchMessage {
  return {
    message: createMessage(messageOverrides),
    siblingsGroup,
  };
}

describe('flattenBranchMessages', () => {
  // info 用户消息直接通过，isActiveBranch 为 true
  it('用户消息应直接通过，isActiveBranch 为 true', () => {
    const items: BranchMessage[] = [
      createBranchMessage({ id: 'u1', role: 'user', content: '你好' }),
    ];

    const result = flattenBranchMessages(items);

    expect(result).toHaveLength(1);
    expect(result[0].message.id).toBe('u1');
    expect(result[0].isActiveBranch).toBe(true);
  });

  // info 无兄弟组的助手消息直接通过，isActiveBranch 来自消息
  it('助手消息无兄弟组时直接通过，isActiveBranch 来自消息', () => {
    const items: BranchMessage[] = [
      createBranchMessage({ id: 'a1', role: 'assistant', content: '回答', isActiveBranch: 1 }),
      createBranchMessage({ id: 'a2', role: 'assistant', content: '回答2', isActiveBranch: 0 }),
    ];

    const result = flattenBranchMessages(items);

    expect(result).toHaveLength(2);
    expect(result[0].message.id).toBe('a1');
    expect(result[0].isActiveBranch).toBe(true);
    expect(result[1].message.id).toBe('a2');
    expect(result[1].isActiveBranch).toBe(false);
  });

  // info 有兄弟组的助手消息：按 modelId 分桶，每桶选一个显示成员
  it('有兄弟组的助手消息应按 modelId 分桶，每桶选一个显示成员', () => {
    const items: BranchMessage[] = [
      createBranchMessage(
        {
          id: 'a1',
          role: 'assistant',
          content: '回答A',
          modelId: 'model-1',
          isActiveBranch: 1,
          createdAt: 100,
        },
        [
          createMessage({ id: 'a2', role: 'assistant', content: '回答A2', modelId: 'model-1', isActiveBranch: 0, createdAt: 110 }),
          createMessage({ id: 'b1', role: 'assistant', content: '回答B', modelId: 'model-2', isActiveBranch: 0, createdAt: 200 }),
        ],
      ),
    ];

    const result = flattenBranchMessages(items);

    // model-1 桶（有 active 成员）和 model-2 桶，共 2 个结果
    expect(result).toHaveLength(2);
    // model-1 桶：active branch 优先
    expect(result[0].message.id).toBe('a1');
    expect(result[0].isActiveBranch).toBe(true);
    // model-2 桶：取最后一个
    expect(result[1].message.id).toBe('b1');
    expect(result[1].isActiveBranch).toBe(false);
  });

  // info 活跃桶选 isActiveBranch === 1 的成员，非活跃桶选最后一个
  it('活跃桶应选择 isActiveBranch === 1 的成员，非活跃桶取最后一个', () => {
    const items: BranchMessage[] = [
      createBranchMessage(
        {
          id: 'a1',
          role: 'assistant',
          content: '回答1',
          modelId: 'model-1',
          isActiveBranch: 0,
          createdAt: 100,
        },
        [
          createMessage({ id: 'a2', role: 'assistant', content: '回答2', modelId: 'model-1', isActiveBranch: 1, createdAt: 110 }),
          createMessage({ id: 'a3', role: 'assistant', content: '回答3', modelId: 'model-1', isActiveBranch: 0, createdAt: 120 }),
        ],
      ),
    ];

    const result = flattenBranchMessages(items);

    // 只有一个 model-1 桶且它是活跃桶，应选 a2
    expect(result).toHaveLength(1);
    expect(result[0].message.id).toBe('a2');
    expect(result[0].isActiveBranch).toBe(true);
  });

  // info 多个模型桶按桶内最早创建时间排序
  it('多个模型桶应按桶内最早创建时间排序', () => {
    const items: BranchMessage[] = [
      createBranchMessage(
        {
          id: 'a1',
          role: 'assistant',
          content: '回答A',
          modelId: 'model-b',
          isActiveBranch: 0,
          createdAt: 300,
        },
        [
          createMessage({ id: 'a2', role: 'assistant', content: '回答B', modelId: 'model-a', isActiveBranch: 0, createdAt: 100 }),
          createMessage({ id: 'a3', role: 'assistant', content: '回答C', modelId: 'model-c', isActiveBranch: 0, createdAt: 200 }),
        ],
      ),
    ];

    const result = flattenBranchMessages(items);

    // 桶排序：model-a（最早 100）→ model-c（最早 200）→ model-b（最早 300）
    expect(result).toHaveLength(3);
    expect(result[0].message.id).toBe('a2');
    expect(result[1].message.id).toBe('a3');
    expect(result[2].message.id).toBe('a1');
  });

  // info 空输入返回空数组
  it('空输入应返回空数组', () => {
    const result = flattenBranchMessages([]);
    expect(result).toEqual([]);
  });
});

describe('buildSiblingsMap', () => {
  // info 为用户消息构建 siblingsGroupId 分组
  it('应为用户消息构建 siblingsGroupId 分组', () => {
    const items: BranchMessage[] = [
      createBranchMessage(
        { id: 'u1', role: 'user', content: '问题1', siblingsGroupId: 'group-1', createdAt: 100 },
        [
          createMessage({ id: 'u2', role: 'user', content: '问题2', siblingsGroupId: 'group-1', createdAt: 200 }),
        ],
      ),
    ];

    const result = buildSiblingsMap(items);

    // 两个消息在同一组，key 为 user:group-1
    expect(result['u1']).toHaveLength(2);
    expect(result['u2']).toHaveLength(2);
    expect(result['u1']).toBe(result['u2']);
  });

  // info 为助手消息构建 siblingsGroupId + modelId 分组
  it('应为助手消息构建 siblingsGroupId + modelId 分组', () => {
    const items: BranchMessage[] = [
      createBranchMessage(
        { id: 'a1', role: 'assistant', content: '回答1', siblingsGroupId: 'group-1', modelId: 'm1', createdAt: 100 },
        [
          createMessage({ id: 'a2', role: 'assistant', content: '回答2', siblingsGroupId: 'group-1', modelId: 'm1', createdAt: 200 }),
        ],
      ),
    ];

    const result = buildSiblingsMap(items);

    expect(result['a1']).toHaveLength(2);
    expect(result['a2']).toHaveLength(2);
  });

  // info 少于 2 个成员的组应被过滤掉
  it('少于 2 个成员的组应被过滤掉', () => {
    const items: BranchMessage[] = [
      createBranchMessage(
        { id: 'u1', role: 'user', content: '问题', siblingsGroupId: 'group-1', createdAt: 100 },
      ),
    ];

    const result = buildSiblingsMap(items);

    // 只有 1 个成员，组被过滤
    expect(result['u1']).toBeUndefined();
  });

  // info 最终索引按 messageId 而非 group key
  it('最终索引应按 messageId 而非 group key', () => {
    const items: BranchMessage[] = [
      createBranchMessage(
        { id: 'u1', role: 'user', content: '问题1', siblingsGroupId: 'group-1', createdAt: 100 },
        [
          createMessage({ id: 'u2', role: 'user', content: '问题2', siblingsGroupId: 'group-1', createdAt: 200 }),
        ],
      ),
    ];

    const result = buildSiblingsMap(items);

    // 索引 key 为 u1 和 u2，而不是 user:group-1
    expect(result['u1']).toBeDefined();
    expect(result['u2']).toBeDefined();
    expect(result['user:group-1']).toBeUndefined();
  });

  // info 用户消息和助手消息应分别分组
  it('用户消息和助手消息应分别分组', () => {
    const items: BranchMessage[] = [
      createBranchMessage(
        { id: 'u1', role: 'user', content: '问题', siblingsGroupId: 'group-1', createdAt: 100 },
        [
          createMessage({ id: 'u2', role: 'user', content: '问题2', siblingsGroupId: 'group-1', createdAt: 200 }),
        ],
      ),
      createBranchMessage(
        { id: 'a1', role: 'assistant', content: '回答', siblingsGroupId: 'group-1', modelId: 'm1', createdAt: 300 },
        [
          createMessage({ id: 'a2', role: 'assistant', content: '回答2', siblingsGroupId: 'group-1', modelId: 'm1', createdAt: 400 }),
        ],
      ),
    ];

    const result = buildSiblingsMap(items);

    // 用户消息组包含 u1, u2
    expect(result['u1']).toHaveLength(2);
    expect(result['u2']).toHaveLength(2);
    // 助手消息组包含 a1, a2（与用户组不同对象）
    expect(result['a1']).toHaveLength(2);
    expect(result['a2']).toHaveLength(2);
    // 用户组和助手组不同
    expect(result['u1']).not.toBe(result['a1']);
  });

  // info 空输入返回空对象
  it('空输入应返回空对象', () => {
    const result = buildSiblingsMap([]);
    expect(result).toEqual({});
  });
});

describe('branchWithoutIds', () => {
  // info 从 BranchMessage 列表中移除指定 ID 的消息
  it('应从 BranchMessage 列表中移除指定 ID 的消息', () => {
    const items: BranchMessage[] = [
      createBranchMessage({ id: 'a', role: 'user', content: 'A' }),
      createBranchMessage({ id: 'b', role: 'user', content: 'B' }),
      createBranchMessage({ id: 'c', role: 'user', content: 'C' }),
    ];

    const result = branchWithoutIds(items, new Set(['b']));

    expect(result).toHaveLength(2);
    expect(result[0].message.id).toBe('a');
    expect(result[1].message.id).toBe('c');
  });

  // info 没有匹配 ID 时返回原数组
  it('没有匹配 ID 时返回原数组', () => {
    const items: BranchMessage[] = [
      createBranchMessage({ id: 'a', role: 'user', content: 'A' }),
      createBranchMessage({ id: 'b', role: 'user', content: 'B' }),
    ];

    const result = branchWithoutIds(items, new Set(['x', 'y']));

    expect(result).toHaveLength(2);
    expect(result).toStrictEqual(items);
  });

  // info 空输入返回空数组
  it('空输入应返回空数组', () => {
    const result = branchWithoutIds([], new Set(['a']));
    expect(result).toEqual([]);
  });
});