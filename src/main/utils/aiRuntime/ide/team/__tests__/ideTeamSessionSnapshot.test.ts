/**
 * getIdeTeamSessionSnapshot 测试 — threads:messages 团队会话恢复快照映射
 *
 * 覆盖：无记录返回 null / 记录存在时任务字段完整映射 / 记录缺省字段不造数据 / 脏数据兜底
 */

// info mock 前缀变量：jest.mock 工厂允许引用（jest 约定）
const mockStoreData = new Map<string, unknown>();

// info mock electron-store：内存 Map 存储（覆盖全局 moduleNameMapper mock，便于注入持久化记录）
jest.mock('electron-store', () => ({
  __esModule: true,
  default: class MockStore {
    get = (key: string): unknown => mockStoreData.get(key);
    set = (key: string, value: unknown): void => {
      mockStoreData.set(key, value);
    };
    delete = (key: string): void => {
      mockStoreData.delete(key);
    };
  },
}));

// info mock logger（编排器模块加载即执行 boot reconcile，避免日志副作用）
jest.mock('../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

// info mock 模型工厂 / ideChatService / token 刷新（快照映射路径不触达，仅切断重依赖链）
jest.mock('../../../core/modelFactory', () => ({
  createLanguageModel: jest.fn(),
}));
jest.mock('../../chat/ideChatService', () => ({
  resolveIdeModelRuntimeConfig: jest.fn(),
  pushIdeChatEvent: jest.fn(),
  buildIdeToolSet: jest.fn(),
}));
jest.mock('../../chat/providerTokenRefreshService', () => ({
  ensureFreshIdeProviderToken: jest.fn(),
}));

// info mock ai SDK（模块加载仅需绑定导出，映射路径不实际调用）
jest.mock('ai', () => ({
  generateText: jest.fn(),
  streamText: jest.fn(),
  stepCountIs: jest.fn(),
  tool: jest.fn(),
}));

import { StoreStorageKey } from '../../../../../consts';
import {
  getIdeTeamSessionSnapshot,
  getIdeTeamTurnSnapshots,
  markTeamTurnAssistantMessage,
} from '../ideTeamOrchestrator';

/** 注入一条完整团队会话记录（含 expertAssignmentKey/acceptanceCriteria/result 全字段任务） */
function seedRecord(threadId: string, record: Record<string, unknown>): void {
  mockStoreData.set(StoreStorageKey.IdeYunaTeamStore, {
    sessions: { [threadId]: record },
  });
}

beforeEach(() => {
  mockStoreData.clear();
});

describe('getIdeTeamSessionSnapshot', () => {
  it('无持久化记录返回 null', () => {
    expect(getIdeTeamSessionSnapshot('thread-none')).toBeNull();
  });

  it('空 threadId 返回 null', () => {
    expect(getIdeTeamSessionSnapshot('')).toBeNull();
  });

  it('记录存在时映射渲染层快照形状（含任务字段完整映射）', () => {
    seedRecord('thread-1', {
      threadId: 'thread-1',
      phase: 'executing',
      tasks: [
        {
          id: 'rev1-t1',
          expertId: 'frontend-1',
          expertAssignmentKey: 'frontend-1#a',
          expertName: '前端专家',
          roleType: 'frontend',
          description: '实现登录页',
          status: 'completed',
          dependencies: [],
          acceptanceCriteria: ['登录成功后跳转首页'],
          result: '已完成登录页',
          kind: 'deliver',
        },
        {
          id: 'rev1-t2',
          expertId: 'qa-1',
          expertName: '测试专家',
          roleType: 'qa',
          description: '回归验证',
          status: 'pending',
          dependencies: ['rev1-t1'],
        },
      ],
      originalUserRequest: '做一个登录页',
      planSummary: '两人分工执行',
      pendingProposalId: null,
      revisions: 0,
      startedAt: 1,
      updatedAt: 2,
    });

    const snapshot = getIdeTeamSessionSnapshot('thread-1');
    expect(snapshot).not.toBeNull();
    expect(snapshot?.phase).toBe('executing');
    expect(snapshot?.planSummary).toBe('两人分工执行');
    // info 持久化记录未保存 lead 叙事与评审结果：置空默认而非造数据
    expect(snapshot?.leaderMessage).toBe('');
    expect(snapshot?.reviewSummary).toBe('');
    expect(snapshot?.reviewVerdict).toBeNull();
    // info finalSummary/timelineEntries 记录无此字段：不输出（restore 侧有缺省兜底）
    expect('finalSummary' in (snapshot ?? {})).toBe(false);
    expect('timelineEntries' in (snapshot ?? {})).toBe(false);

    const tasks = snapshot?.tasks as Array<Record<string, unknown>>;
    expect(Array.isArray(tasks)).toBe(true);
    expect(tasks).toHaveLength(2);
    // info 任务 1：记录中存在的字段逐一透传（kind 非渲染层快照契约，不透传）
    expect(tasks[0]).toEqual({
      id: 'rev1-t1',
      expertId: 'frontend-1',
      expertAssignmentKey: 'frontend-1#a',
      expertName: '前端专家',
      roleType: 'frontend',
      description: '实现登录页',
      status: 'completed',
      dependencies: [],
      acceptanceCriteria: ['登录成功后跳转首页'],
      result: '已完成登录页',
    });
    // info 任务 2：记录缺省 expertAssignmentKey/result 时字段省略，不造数据
    expect('expertAssignmentKey' in tasks[1]).toBe(false);
    expect('result' in tasks[1]).toBe(false);
    // info 缺省 acceptanceCriteria 映射为空数组（采用 restore 的字符串数组契约）
    expect(tasks[1].dependencies).toEqual(['rev1-t1']);
    expect(tasks[1].acceptanceCriteria).toEqual([]);
  });

  it('脏数据 tasks 非数组时兜底为空数组', () => {
    seedRecord('thread-2', {
      threadId: 'thread-2',
      phase: 'planning',
      tasks: 'corrupt',
      originalUserRequest: '',
      planSummary: '',
      pendingProposalId: null,
      revisions: 0,
      startedAt: 1,
      updatedAt: 2,
    });
    const snapshot = getIdeTeamSessionSnapshot('thread-2');
    expect(snapshot).not.toBeNull();
    expect(snapshot?.tasks).toEqual([]);
  });

  it('记录含叙事/评审/transcript 字段时完整透传（恢复链路详情不空白）', () => {
    seedRecord('thread-3', {
      threadId: 'thread-3',
      phase: 'delivering',
      tasks: [
        {
          id: 'rev1-t1',
          expertId: 'frontend-1',
          expertName: '前端专家',
          roleType: 'frontend',
          description: '实现登录页',
          status: 'completed',
          dependencies: [],
          result: '已完成登录页',
          transcript: ['已完成登录页：实现了表单校验与跳转逻辑'],
        },
        {
          id: 'rev1-t2',
          expertId: 'reviewer-1',
          expertName: '评审专家',
          roleType: 'reviewer',
          description: '交付评审',
          status: 'completed',
          dependencies: ['rev1-t1'],
          result: '评审通过',
        },
      ],
      originalUserRequest: '做一个登录页',
      planSummary: '两人分工执行',
      leaderMessage: '团队已按计划完成登录页交付',
      reviewSummary: '代码质量达标，评审通过',
      reviewVerdict: 'approved',
      finalSummary: '【最终交付】登录页已完成',
      pendingProposalId: null,
      revisions: 0,
      startedAt: 1,
      updatedAt: 2,
    });

    const snapshot = getIdeTeamSessionSnapshot('thread-3');
    expect(snapshot).not.toBeNull();
    expect(snapshot?.leaderMessage).toBe('团队已按计划完成登录页交付');
    expect(snapshot?.reviewSummary).toBe('代码质量达标，评审通过');
    expect(snapshot?.reviewVerdict).toBe('approved');
    expect(snapshot?.finalSummary).toBe('【最终交付】登录页已完成');

    const tasks = snapshot?.tasks as Array<Record<string, unknown>>;
    // info transcript 有值时透传（详情面板重建 workflow 数据源）
    expect(tasks[0].transcript).toEqual(['已完成登录页：实现了表单校验与跳转逻辑']);
    // info transcript 缺省时字段省略，不造数据
    expect('transcript' in tasks[1]).toBe(false);
  });

  it('脏数据叙事字段非字符串时兜底空串', () => {
    seedRecord('thread-4', {
      threadId: 'thread-4',
      phase: 'executing',
      tasks: [],
      originalUserRequest: '',
      planSummary: '',
      leaderMessage: 123,
      reviewSummary: null,
      reviewVerdict: 'bogus',
      pendingProposalId: null,
      revisions: 0,
      startedAt: 1,
      updatedAt: 2,
    });
    const snapshot = getIdeTeamSessionSnapshot('thread-4');
    expect(snapshot).not.toBeNull();
    expect(snapshot?.leaderMessage).toBe('');
    expect(snapshot?.reviewSummary).toBe('');
  });

  it('多轮记录按开始时间升序下发，最近一轮作为恢复会话', () => {
    mockStoreData.set(StoreStorageKey.IdeYunaTeamStore, {
      sessions: {
        'thread-multi': [
          {
            threadId: 'thread-multi',
            userMessageId: 'u2',
            assistantMessageId: 'a2',
            phase: 'delivering',
            tasks: [],
            planSummary: '第二轮',
            leaderMessage: '第二轮叙事',
            finalSummary: '第二轮交付',
            startedAt: 200,
            updatedAt: 300,
          },
          {
            threadId: 'thread-multi',
            userMessageId: 'u1',
            phase: 'delivering',
            tasks: [],
            planSummary: '第一轮',
            leaderMessage: '第一轮叙事',
            finalSummary: '第一轮交付',
            startedAt: 100,
            updatedAt: 150,
          },
        ],
      },
    });

    const turns = getIdeTeamTurnSnapshots('thread-multi');
    expect(turns).toHaveLength(2);
    expect(turns[0]?.userMessageId).toBe('u1');
    expect(turns[1]?.userMessageId).toBe('u2');
    expect(turns[1]?.assistantMessageId).toBe('a2');
    const latest = getIdeTeamSessionSnapshot('thread-multi');
    expect(latest?.finalSummary).toBe('第二轮交付');
  });

  it('markTeamTurnAssistantMessage 按用户消息锚点回填终态消息 id', () => {
    mockStoreData.set(StoreStorageKey.IdeYunaTeamStore, {
      sessions: {
        'thread-anchor': [
          { threadId: 'thread-anchor', userMessageId: 'u1', startedAt: 1 },
          { threadId: 'thread-anchor', userMessageId: 'u2', startedAt: 2 },
        ],
      },
    });

    markTeamTurnAssistantMessage('thread-anchor', 'u1', 'a1');

    const turns = getIdeTeamTurnSnapshots('thread-anchor');
    expect(turns[0]?.assistantMessageId).toBe('a1');
    expect('assistantMessageId' in (turns[1] ?? {})).toBe(false);
  });
});
