/**
 * @jest-environment node
 */
// info 审批对话框与显示租约联动用例：等待回答暂停持有，回答/中止后恢复

import {
  resolveToolApproval,
  waitToolApproval,
} from '../agentInteractionCore';

jest.mock('../../computer/displayLifecycle', () => ({
  pauseComputerDisplayForDialog: jest.fn(),
  resumeComputerDisplayAfterDialog: jest.fn(),
}));

/** 读取被 mock 的显示联动 */
function displayHooks(): {
  pause: jest.Mock;
  resume: jest.Mock;
} {
  const module = jest.requireMock('../../computer/displayLifecycle') as {
    pauseComputerDisplayForDialog: jest.Mock;
    resumeComputerDisplayAfterDialog: jest.Mock;
  };
  return {
    pause: module.pauseComputerDisplayForDialog,
    resume: module.resumeComputerDisplayAfterDialog,
  };
}

/** 构造最小审批参数 */
function approvalParams(threadId: string, signal: AbortSignal) {
  return {
    threadId,
    signal,
    emit: jest.fn(),
    toolName: 'desktopControl',
    detail: '允许前台电脑控制？',
  };
}

describe('审批对话框显示租约联动', () => {
  beforeEach(() => {
    const { pause, resume } = displayHooks();
    pause.mockClear();
    resume.mockClear();
  });

  it('审批卡展示时暂停显示，用户回答后恢复', async () => {
    const controller = new AbortController();
    const params = approvalParams('thread-display-a', controller.signal);
    const pending = waitToolApproval(params);

    expect(params.emit).toHaveBeenCalledTimes(1);
    expect(displayHooks().pause).toHaveBeenCalledWith('thread-display-a');
    expect(displayHooks().resume).not.toHaveBeenCalled();

    const approvalId = params.emit.mock.calls[0]![0] as { approvalId: string };
    expect(resolveToolApproval(approvalId.approvalId, true)).toBe(true);
    await expect(pending).resolves.toBe(true);
    expect(displayHooks().resume).toHaveBeenCalledWith('thread-display-a');
  });

  it('轮次中止时恢复显示且按拒绝结算', async () => {
    const controller = new AbortController();
    const params = approvalParams('thread-display-b', controller.signal);
    const pending = waitToolApproval(params);

    controller.abort();
    await expect(pending).resolves.toBe(false);
    expect(displayHooks().resume).toHaveBeenCalledWith('thread-display-b');
  });

  it('会话记忆命中时无对话框，不触发暂停/恢复', async () => {
    const first = new AbortController();
    const firstParams = approvalParams('thread-display-c', first.signal);
    const firstPending = waitToolApproval(firstParams);
    const approvalId = firstParams.emit.mock.calls[0]![0] as { approvalId: string };
    resolveToolApproval(approvalId.approvalId, true, 'session');
    await firstPending;
    displayHooks().pause.mockClear();
    displayHooks().resume.mockClear();

    const second = new AbortController();
    const secondParams = approvalParams('thread-display-c', second.signal);
    await expect(waitToolApproval(secondParams)).resolves.toBe(true);
    expect(secondParams.emit).not.toHaveBeenCalled();
    expect(displayHooks().pause).not.toHaveBeenCalled();
    expect(displayHooks().resume).not.toHaveBeenCalled();
  });
});
