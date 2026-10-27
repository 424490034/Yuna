/**
 * @jest-environment node
 */
// info 终端 AI Skills / Sessions 路由单元测试
// info 覆盖：Skills 映射 / 会话列表 / 会话详情 / 清除会话

// info mock logger
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock 运行时准备（Skills 全量来源）
const mockPrepareRuntime = jest.fn();
jest.mock('../../../../aiRuntime/core/prepareRuntime', () => ({
  prepareRuntime: (...args: unknown[]) => mockPrepareRuntime(...args),
}));

// info mock 自动命名记录清理
const mockClearNamingRecord = jest.fn();
const mockClearAllNamingRecords = jest.fn();
jest.mock('../../../../aiRuntime/core/sessionNamingService', () => ({
  clearNamingRecord: (...args: unknown[]) => mockClearNamingRecord(...args),
  clearAllNamingRecords: (...args: unknown[]) => mockClearAllNamingRecords(...args),
}));

// info mock 工具审批缓存清理
const mockClearApprovedTools = jest.fn();
const mockClearAllApprovedTools = jest.fn();
jest.mock('../../../../aiRuntime/core/toolAdapter', () => ({
  clearApprovedTools: (...args: unknown[]) => mockClearApprovedTools(...args),
  clearAllApprovedTools: (...args: unknown[]) => mockClearAllApprovedTools(...args),
}));

// info 内存后端（测试隔离，不触真实 SQLite）
let mockMemory: import('../../../../aiRuntime/core/session').MemoryBackend;
jest.mock('../../../../aiRuntime/core/session', () => {
  const actual = jest.requireActual('../../../../aiRuntime/core/session');
  return {
    ...actual,
    getSqliteBackend: () => mockMemory,
  };
});

import { MemoryBackend } from '../../../../aiRuntime/core/session';
import { SessionManager } from '../../../../aiRuntime/core/sessionManager';
import { NodeIPCServerUrl } from '../../../consts/router';
import terminalSessionsRouter from '../sessions';

// info 路由处理函数签名（测试用宽松类型）
type TestHandler = (requestData: unknown) => Promise<{ data: Record<string, unknown> }>;

// info 断言用宽松路由表
const handlers = terminalSessionsRouter as unknown as Record<string, TestHandler>;

// info 构造请求体
function buildRequest(body: Record<string, unknown>): unknown {
  return { requestBody: { body } };
}

// info 创建终端会话 Topic 并返回其 ID
async function seedTerminalTopic(title: string): Promise<string> {
  const topic = await mockMemory.createTopic({
    assistantId: 'default',
    featureType: 'terminal',
    title,
    status: 'active',
    permissions: {
      canView: true,
      canEdit: true,
      canDelete: true,
      canExport: false,
    },
    orderKey: String(Date.now()),
  });
  return topic.id;
}

describe('terminal sessions 路由', () => {
  beforeEach(() => {
    mockMemory = new MemoryBackend();
    jest.clearAllMocks();
  });

  // 测试用例: Skills 列表映射保留字段
  it('获取终端 Skills 列表', async () => {
    mockPrepareRuntime.mockResolvedValue({
      allSkills: [
        {
          slug: 'edge-demo',
          name: '演示技能',
          description: '说明',
          enabled: true,
          source: 'builtin',
        },
      ],
    });

    const result = await handlers[NodeIPCServerUrl.TerminalAISkills](
      buildRequest({}),
    );

    expect(result.data.skills).toEqual([
      {
        slug: 'edge-demo',
        name: '演示技能',
        description: '说明',
        enabled: true,
        source: 'builtin',
      },
    ]);
  });

  // 测试用例: 会话列表字段映射
  it('列出终端会话', async () => {
    const manager = new SessionManager(undefined, mockMemory, 'terminal');
    const conversationId = await seedTerminalTopic('你好');
    await manager.appendMessage(conversationId, { role: 'user', content: '你好' });

    const result = await handlers[NodeIPCServerUrl.TerminalAISessionsList](
      buildRequest({}),
    );
    const sessions = result.data.sessions as Array<Record<string, unknown>>;

    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({
      conversationId,
      messageCount: 1,
      title: '你好',
    });
    expect(typeof sessions[0].lastActivity).toBe('number');
  });

  // 测试用例: 会话详情返回消息；空会话返回 null
  it('获取终端会话详情与空态', async () => {
    const manager = new SessionManager(undefined, mockMemory, 'terminal');
    const conversationId = await seedTerminalTopic('会话');
    await manager.appendMessage(conversationId, { role: 'user', content: '你好' });
    await manager.appendMessage(conversationId, { role: 'assistant', content: '回复' });

    const result = await handlers[NodeIPCServerUrl.TerminalAISessionsGet](
      buildRequest({ conversationId }),
    );
    expect(result.data.messages).toEqual([
      { role: 'user', content: '你好' },
      { role: 'assistant', content: '回复' },
    ]);

    const empty = await handlers[NodeIPCServerUrl.TerminalAISessionsGet](
      buildRequest({ conversationId: 'conv-missing' }),
    );
    expect(empty.data.messages).toBeNull();
  });

  // 测试用例: 清除会话 → 清理命名记录与审批缓存
  it('清除终端会话并清理缓存', async () => {
    const result = await handlers[NodeIPCServerUrl.TerminalAISessionsClear](
      buildRequest({ conversationId: 'conv-1' }),
    );

    expect(result.data).toEqual({ ok: true });
    expect(mockClearNamingRecord).toHaveBeenCalledWith('conv-1');
    expect(mockClearApprovedTools).toHaveBeenCalledWith('conv-1');
  });

  // 测试用例: 清除全部会话 → 清理全部缓存
  it('清除全部终端会话并清理全部缓存', async () => {
    const result = await handlers[NodeIPCServerUrl.TerminalAISessionsClearAll](
      buildRequest({}),
    );

    expect(result.data).toEqual({ ok: true });
    expect(mockClearAllNamingRecords).toHaveBeenCalledTimes(1);
    expect(mockClearAllApprovedTools).toHaveBeenCalledTimes(1);
  });
});
