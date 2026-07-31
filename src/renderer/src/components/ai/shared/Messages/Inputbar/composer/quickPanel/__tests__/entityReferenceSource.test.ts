// info 实体引用源测试 — 验证 getEntityReferenceItems 过滤和缓存逻辑
import { getEntityReferenceItems, clearEntityReferenceCache } from '../entityReferenceSource';

// info Mock axiosInstance（test 文件在 __tests__/ 下，比源文件多一层）
jest.mock('../../../../../../../../../setupAxios', () => ({
  axiosInstance: {
    post: jest.fn(),
  },
}));

// info Mock NodeIPCServerUrl
jest.mock('../../../../../../../../consts/request', () => ({
  NodeIPCServerUrl: {
    AISessionsList: '/api/ai/sessions/list',
  },
}));

import { axiosInstance } from '../../../../../../../../../setupAxios';

const mockPost = axiosInstance.post as jest.MockedFunction<typeof axiosInstance.post>;

// info 构建模拟会话数据
function makeSessions(count: number) {
  return Array.from({ length: count }, (_, i) => ({
    id: `session-${i}`,
    title: `对话 ${i}`,
    lastActiveAt: Date.now() - i * 1000,
    messageCount: 10 + i,
  }));
}

describe('getEntityReferenceItems', () => {
  beforeEach(() => {
    clearEntityReferenceCache();
    mockPost.mockReset();
    mockPost.mockResolvedValue({
      data: { data: { sessions: makeSessions(5) } },
    });
  });

  it('空查询返回最近对话列表（最多10条）', async () => {
    const items = await getEntityReferenceItems('', 'edge');
    expect(items.length).toBeGreaterThan(0);
    expect(items.length).toBeLessThanOrEqual(10);
    // info 验证 item 结构
    const first = items[0];
    expect(first.kind).toBe('reference');
    expect(first.payload).toHaveProperty('conversationId');
    expect(first.payload).toHaveProperty('title');
  });

  it('根据标签过滤', async () => {
    mockPost.mockResolvedValue({
      data: { data: { sessions: [{ id: 's1', title: '测试对话', lastActiveAt: Date.now(), messageCount: 5 }] } },
    });
    const items = await getEntityReferenceItems('测试', 'edge');
    expect(items.length).toBe(1);
    expect(items[0].label).toBe('测试对话');
  });

  it('无匹配时返回空数组', async () => {
    mockPost.mockResolvedValue({
      data: { data: { sessions: [{ id: 's1', title: '测试', lastActiveAt: Date.now(), messageCount: 5 }] } },
    });
    const items = await getEntityReferenceItems('xyz-not-found', 'edge');
    // info 无匹配时返回空状态项
    expect(items.length).toBe(1);
    expect(items[0].id).toBe('entity-reference:no-results');
    expect(items[0].disabled).toBe(true);
  });

  it('API 失败时返回空数组', async () => {
    mockPost.mockRejectedValue(new Error('Network error'));
    const items = await getEntityReferenceItems('', 'edge');
    // info 首次调用且 API 失败，缓存为空，返回空状态项
    expect(items.length).toBe(1);
    expect(items[0].id).toBe('entity-reference:no-results');
  });

  it('缓存命中时不重复请求 API', async () => {
    await getEntityReferenceItems('', 'edge');
    // info 第二次调用应命中缓存
    const callCount = mockPost.mock.calls.length;
    await getEntityReferenceItems('', 'edge');
    expect(mockPost.mock.calls.length).toBe(callCount);
  });

  it('大小写不敏感', async () => {
    mockPost.mockResolvedValue({
      data: { data: { sessions: [{ id: 's1', title: 'ABC对话', lastActiveAt: Date.now(), messageCount: 5 }] } },
    });
    const items = await getEntityReferenceItems('abc', 'edge');
    expect(items.length).toBe(1);
  });
});

describe('clearEntityReferenceCache', () => {
  it('清除缓存后重新请求 API', async () => {
    mockPost.mockResolvedValue({
      data: { data: { sessions: makeSessions(3) } },
    });
    await getEntityReferenceItems('', 'edge');
    const callCount = mockPost.mock.calls.length;
    clearEntityReferenceCache();
    await getEntityReferenceItems('', 'edge');
    // info 清除缓存后应重新请求
    expect(mockPost.mock.calls.length).toBeGreaterThan(callCount);
  });
});