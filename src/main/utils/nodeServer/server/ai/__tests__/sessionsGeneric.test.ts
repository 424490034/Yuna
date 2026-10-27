/**
 * @jest-environment node
 */
// info 通用 AI 会话管理 API 单元测试
// info 覆盖：创建/列表/详情/重命名/清除/未知 featureType，全部走会话底座

// info mock logger
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock AgentSession 运行时服务（避免加载 ESM-only ClaudeCode 驱动链）
jest.mock('../../../../aiRuntime/agentSession/AgentSessionRuntimeService', () => ({
  getAgentSessionRuntimeService: jest.fn(() => ({
    ensureTraceId: jest.fn(() => null),
  })),
}));

// info mock 自动命名记录清理
jest.mock('../../../../aiRuntime/core/sessionNamingService', () => ({
  clearNamingRecord: jest.fn(),
  clearAllNamingRecords: jest.fn(),
}));

// info mock 工具审批缓存清理
jest.mock('../../../../aiRuntime/core/toolAdapter', () => ({
  clearApprovedTools: jest.fn(),
  clearAllApprovedTools: jest.fn(),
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
import {
  listSessions,
  getSession,
  createSession,
  renameSession,
  clearSession,
  clearAllSessions,
} from '../sessions';
import type { AISessionsRequestBody } from '../sessions';

// info 构造请求参数
function buildRequest(
  body: AISessionsRequestBody,
): { requestBody: { body: AISessionsRequestBody } } {
  return { requestBody: { body } };
}

// info 调用结果宽松取值（各 handler 返回 { data: ... }）
function dataOf<T>(result: { data: T }): T {
  return result.data;
}

describe('server/ai/sessions', () => {
  beforeEach(() => {
    mockMemory = new MemoryBackend();
    jest.clearAllMocks();
  });

  // 测试用例: 新建会话后可在列表中读取
  it('创建会话并列出', async () => {
    const created = await createSession(
      buildRequest({ featureType: 'terminal', title: '我的会话' }) as never,
    );
    const session = dataOf(created).session;
    expect(session.title).toBe('我的会话');

    const listed = await listSessions(
      buildRequest({ featureType: 'terminal' }) as never,
    );
    expect(dataOf(listed).sessions).toHaveLength(1);
    expect(dataOf(listed).sessions[0].id).toBe(session.id);
    expect(dataOf(listed).sessions[0].messageCount).toBe(0);
  });

  // 测试用例: 无标题时沿用默认标题「新会话」
  it('无标题创建时使用默认标题', async () => {
    const created = await createSession(
      buildRequest({ featureType: 'terminal' }) as never,
    );
    expect(dataOf(created).session.title).toBe('新会话');
  });

  // 测试用例: 详情返回元数据与完整消息映射
  it('获取会话详情与消息映射', async () => {
    const created = await createSession(
      buildRequest({ featureType: 'edge', title: 'Edge 会话' }) as never,
    );
    const sessionId = dataOf(created).session.id;
    const manager = new SessionManager(undefined, mockMemory, 'edge');
    await manager.appendMessage(sessionId, { role: 'user', content: '你好' });
    await manager.appendMessage(sessionId, { role: 'assistant', content: '回复' });

    const detail = await getSession(
      buildRequest({ featureType: 'edge', conversationId: sessionId }) as never,
    );
    const data = dataOf(detail);
    expect(data.meta?.id).toBe(sessionId);
    expect(data.messages).toHaveLength(2);
    expect(data.messages?.[0]).toMatchObject({ role: 'user', content: '你好' });
    expect(data.messages?.[1]).toMatchObject({ role: 'assistant', content: '回复' });
  });

  // 测试用例: 缺少 conversationId → 返回空详情（保持既有语义）
  it('缺少 conversationId 时返回空详情', async () => {
    const detail = await getSession(
      buildRequest({ featureType: 'edge' }) as never,
    );
    expect(dataOf(detail)).toEqual({ meta: null, messages: null });
  });

  // 测试用例: 重命名后元数据标题更新
  it('重命名会话', async () => {
    const created = await createSession(
      buildRequest({ featureType: 'desktop', title: '旧标题' }) as never,
    );
    const sessionId = dataOf(created).session.id;

    const renamed = await renameSession(
      buildRequest({
        featureType: 'desktop',
        conversationId: sessionId,
        title: '新标题',
      }) as never,
    );
    expect(dataOf(renamed)).toEqual({ success: true });

    const detail = await getSession(
      buildRequest({ featureType: 'desktop', conversationId: sessionId }) as never,
    );
    expect(dataOf(detail).meta?.title).toBe('新标题');
  });

  // 测试用例: 清除会话不抛错且返回成功
  it('清除指定会话与全部会话', async () => {
    const created = await createSession(
      buildRequest({ featureType: 'wallpaper', title: '壁纸会话' }) as never,
    );
    const sessionId = dataOf(created).session.id;

    const cleared = await clearSession(
      buildRequest({ featureType: 'wallpaper', conversationId: sessionId }) as never,
    );
    expect(dataOf(cleared)).toEqual({ success: true });

    const clearedAll = await clearAllSessions(
      buildRequest({ featureType: 'wallpaper' }) as never,
    );
    expect(dataOf(clearedAll)).toEqual({ success: true });
  });

  // 测试用例: 未知 featureType → 明确报错
  it('未知 featureType 报错', async () => {
    await expect(
      listSessions(buildRequest({ featureType: 'unknown' }) as never),
    ).rejects.toThrow('未知的 featureType: unknown');
  });
});
