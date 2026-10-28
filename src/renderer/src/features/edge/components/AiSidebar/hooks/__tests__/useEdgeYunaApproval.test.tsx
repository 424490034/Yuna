// info Edge 审批策略测试：自动审批拦截与切换线程后的展示复位
import { act, renderHook } from '@testing-library/react';
import { useEdgeYunaApproval } from '../useEdgeYunaApproval';

// info 测试壳（仅需 invoke）
const invoke = jest.fn(async () => ({ ok: true }));
const shell = { invoke } as unknown as NonNullable<Window['yunaShell']>;

describe('useEdgeYunaApproval', () => {
  beforeEach(() => {
    invoke.mockClear();
  });

  it('自动模式下审批请求直接回写主进程且不展示审批卡', () => {
    const { result } = renderHook(() =>
      useEdgeYunaApproval({ shell, readCurrentThreadId: () => 't1' }),
    );

    act(() => {
      result.current.activateAutoApprove('t1', true);
    });
    act(() => {
      result.current.setToolApprovalRequest({ approvalId: 'a1', toolName: 'Bash' });
    });

    expect(invoke).toHaveBeenCalledWith('agent:toolApprovalRespond', {
      approvalId: 'a1',
      approved: true,
      scope: 'session',
    });
    expect(result.current.toolApprovalRequest).toBeNull();
    expect(result.current.autoApproveActive).toBe(true);
  });

  it('切换到其他线程后 autoApproveActive 不再陈旧', () => {
    // info 当前线程可变量（模拟 useThreads 的 currentId 变化）
    let currentThreadId = 't1';
    const { result, rerender } = renderHook(() =>
      useEdgeYunaApproval({ shell, readCurrentThreadId: () => currentThreadId }),
    );

    act(() => {
      result.current.activateAutoApprove('t1', true);
    });
    expect(result.current.autoApproveActive).toBe(true);

    currentThreadId = 't2';
    rerender();

    expect(result.current.autoApproveActive).toBe(false);
  });

  it('人工审批回写失败时保留卡片并标记错误，可重试成功', async () => {
    // info 审批回写先失败后成功
    let fail = true;
    const respondInvoke = jest.fn(async () => (fail ? { ok: false } : { ok: true }));
    const failShell = { invoke: respondInvoke } as unknown as NonNullable<Window['yunaShell']>;
    const { result } = renderHook(() =>
      useEdgeYunaApproval({
        shell: failShell,
        readCurrentThreadId: () => 't1',
        t: (key: string) => key,
      }),
    );

    act(() => {
      result.current.setToolApprovalRequest({ approvalId: 'a1', toolName: 'Bash' });
    });

    await act(async () => {
      await result.current.respondToolApproval(true);
    });

    expect(result.current.toolApprovalRequest).toMatchObject({
      approvalId: 'a1',
      submitError: 'agent.toolApproval.respondFailed',
    });

    // info 重试成功后清卡
    fail = false;
    await act(async () => {
      await result.current.respondToolApproval(true);
    });

    expect(result.current.toolApprovalRequest).toBeNull();
  });

  it('自动放行回写失败时恢复卡片并标记错误', async () => {
    // info 自动放行回写失败
    const failInvoke = jest.fn(async () => ({ ok: false }));
    const failShell = { invoke: failInvoke } as unknown as NonNullable<Window['yunaShell']>;
    const { result } = renderHook(() =>
      useEdgeYunaApproval({
        shell: failShell,
        readCurrentThreadId: () => 't1',
        t: (key: string) => key,
      }),
    );

    await act(async () => {
      result.current.activateAutoApprove('t1', true);
      result.current.setToolApprovalRequest({ approvalId: 'a1', toolName: 'Bash' });
      await Promise.resolve();
    });

    expect(result.current.toolApprovalRequest).toMatchObject({
      approvalId: 'a1',
      submitError: 'agent.toolApproval.respondFailed',
    });
  });
});
