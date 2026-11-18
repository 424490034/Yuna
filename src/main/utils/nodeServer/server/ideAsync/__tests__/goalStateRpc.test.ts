/**
 * goalStateRpc 测试：状态查询与用户停止动作
 */

jest.mock('../../../../aiRuntime/ide/goals/goalModeHost', () => ({
  peekGoalModeStateForThread: jest.fn(),
  getGoalModeRuntimeForThread: jest.fn(),
}));

import handler from '../goalStateRpc';
import type { IdeGoalStateRpcResp } from '../goalStateRpc';
import type { GoalModeState } from '../../../../aiRuntime/ide/goals/goalModeCore';
import * as goalModeHost from '../../../../aiRuntime/ide/goals/goalModeHost';

/** 宿主 mock 视图 */
const hostMock = goalModeHost as unknown as {
  peekGoalModeStateForThread: jest.Mock;
  getGoalModeRuntimeForThread: jest.Mock;
};

/** 构造暂停态 */
function pausedState(): GoalModeState {
  return {
    enabled: false,
    mode: 'active',
    goal: {
      id: 'goal-stop-1',
      objective: '停止验证',
      status: 'paused',
      tokensUsed: 12,
      timeUsedSeconds: 3,
      createdAt: 1,
      updatedAt: 2,
    },
  };
}

/** 调用 RPC（请求体解包形状） */
function invoke(body: Record<string, unknown>): Promise<IdeGoalStateRpcResp> {
  return (handler as (props: unknown) => Promise<IdeGoalStateRpcResp>)({
    requestBody: { body },
  });
}

describe('goalStateRpc', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('get：返回线程目标状态', async () => {
    const state = pausedState();
    hostMock.peekGoalModeStateForThread.mockReturnValue(state);
    const result = await invoke({ action: 'get', threadId: 'thread-1' });
    expect(result).toEqual({ ok: true, state });
  });

  it('get：缺少 threadId 拒绝', async () => {
    const result = await invoke({ action: 'get' });
    expect(result.ok).toBe(false);
  });

  it('stop：调用 runtime.pauseGoal 并回传暂停态', async () => {
    const state = pausedState();
    const pauseGoal = jest.fn().mockResolvedValue(state);
    hostMock.getGoalModeRuntimeForThread.mockReturnValue({ pauseGoal });
    hostMock.peekGoalModeStateForThread.mockReturnValue(state);

    const result = await invoke({ action: 'stop', threadId: 'thread-1' });

    expect(pauseGoal).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ ok: true, state });
  });

  it('stop：runtime 未挂载时明确报错', async () => {
    hostMock.getGoalModeRuntimeForThread.mockReturnValue(null);
    const result = await invoke({ action: 'stop', threadId: 'thread-1' });
    expect(result.ok).toBe(false);
    expect(result.error).toContain('not ready');
  });
});
