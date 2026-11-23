/**
 * observabilityRpc 测试 — 路由注册、请求转发与依赖装配。
 */

import { aggregateUsageJournal } from '../../../../aiRuntime/ide/stats/usageJournalAggregate';
import { NodeIPCServerUrl } from '../../../consts/router';

jest.mock('../chatRpc', () => ({ sessionStoreContext: jest.fn() }));
jest.mock('../../../../aiRuntime/ide/chat/usageStatsService', () => ({
  readIdeUsageJournalRange: jest.fn(),
}));
jest.mock('../../../../aiRuntime/ide/session/toolApprovalRecordsStore', () => ({
  loadToolApprovalReplay: jest.fn(),
}));

import { sessionStoreContext } from '../chatRpc';
import { readIdeUsageJournalRange } from '../../../../aiRuntime/ide/chat/usageStatsService';
import { loadToolApprovalReplay } from '../../../../aiRuntime/ide/session/toolApprovalRecordsStore';
import observabilityRpc, { observabilityRoute } from '../observabilityRpc';

/** 会话上下文 mock 视图 */
const sessionMock = sessionStoreContext as jest.MockedFunction<typeof sessionStoreContext>;

/** 审批回放 mock 视图 */
const replayMock = loadToolApprovalReplay as jest.MockedFunction<typeof loadToolApprovalReplay>;

/** 范围账本 mock 视图 */
const usageMock = readIdeUsageJournalRange as jest.MockedFunction<typeof readIdeUsageJournalRange>;

/** 构造路由入参 */
function makeProps(body?: Record<string, unknown>): Parameters<typeof observabilityRpc>[0] {
  return { requestBody: { body } } as unknown as Parameters<typeof observabilityRpc>[0];
}

beforeEach(() => {
  sessionMock.mockReset();
  replayMock.mockReset();
  usageMock.mockReset();
  sessionMock.mockReturnValue({
    root: 'D:/sessions',
    meta: { workspaceKey: 'D:/workspace', title: '会话', createdAt: 1 },
  });
  replayMock.mockResolvedValue([]);
  usageMock.mockResolvedValue({ available: true, aggregate: aggregateUsageJournal([]) });
});

describe('observabilityRpc 路由注册', () => {
  it('新增唯一路由枚举并指向固定路径', () => {
    expect(NodeIPCServerUrl.IdeObservabilityRpc).toBe('/ide/observability/rpc');
  });

  it('路由注册表包含该处理器', () => {
    expect(observabilityRoute[NodeIPCServerUrl.IdeObservabilityRpc]).toBe(observabilityRpc);
  });
});

describe('observabilityRpc 请求转发', () => {
  it('审批回放按线程装配会话上下文', async () => {
    const response = await observabilityRpc(
      makeProps({ action: 'approvalReplay', payload: { threadId: 'thread-1' } }),
    );

    expect(sessionMock).toHaveBeenCalledWith('thread-1');
    expect(replayMock).toHaveBeenCalledWith({
      root: 'D:/sessions',
      meta: { workspaceKey: 'D:/workspace', title: '会话', createdAt: 1 },
      threadId: 'thread-1',
    });
    expect(response).toMatchObject({ ok: true });
  });

  it('范围账本转发区间', async () => {
    const response = await observabilityRpc(
      makeProps({ action: 'usageJournalRange', payload: { fromMs: 1, toMs: 2 } }),
    );

    expect(usageMock).toHaveBeenCalledWith(1, 2);
    expect(response).toMatchObject({ ok: true });
  });

  it('缺少请求体返回 invalid-request', async () => {
    const response = await observabilityRpc(
      undefined as unknown as Parameters<typeof observabilityRpc>[0],
    );
    expect(response).toMatchObject({ ok: false, code: 'invalid-request' });
  });
});
