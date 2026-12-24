/**
 * useTeamSession 关闭中央专家面板测试
 *
 * 验证：关闭后清空选中并抑制新任务自动选中；新团队会话开始时恢复自动选中。
 */
import { renderHook, act } from '@testing-library/react';
import { useTeamSession } from '../../../../../../agent-chat/src/hooks/useTeamSession';
import type { ChatStreamPayload } from '../../../../../../agent-chat/src/types/ipcTypes';

/** 构造团队任务创建事件 */
function buildTaskCreated(threadId: string, taskId: string): ChatStreamPayload {
  return {
    type: 'team_task_created',
    threadId,
    task: {
      id: taskId,
      expertId: 'frontend-1',
      expertName: '前端专家',
      roleType: 'frontend',
      description: '实现登录页',
      status: 'pending',
      dependencies: [],
      acceptanceCriteria: [],
    },
  } as ChatStreamPayload;
}

describe('useTeamSession 关闭专家面板', () => {
  it('关闭后清空选中并抑制新任务自动选中', () => {
    const { result } = renderHook(() => useTeamSession());

    act(() => {
      result.current.startTeamSession('thread-close', '做一个登录页');
      result.current.applyTeamPayload(buildTaskCreated('thread-close', 't1'));
    });
    expect(result.current.sessionsByThread['thread-close']?.selectedTaskId).toBe('t1');

    act(() => {
      result.current.dismissTeamTaskPanel('thread-close');
    });
    expect(result.current.sessionsByThread['thread-close']?.selectedTaskId).toBeNull();
    expect(result.current.sessionsByThread['thread-close']?.autoSelectSuppressed).toBe(true);

    act(() => {
      result.current.applyTeamPayload(buildTaskCreated('thread-close', 't2'));
    });
    // info 关闭后新任务不覆盖编辑区
    expect(result.current.sessionsByThread['thread-close']?.selectedTaskId).toBeNull();
  });

  it('新团队会话开始时恢复自动选中', () => {
    const { result } = renderHook(() => useTeamSession());

    act(() => {
      result.current.startTeamSession('thread-new', '第一轮');
      result.current.dismissTeamTaskPanel('thread-new');
      result.current.startTeamSession('thread-new', '第二轮');
      result.current.applyTeamPayload(buildTaskCreated('thread-new', 't3'));
    });

    expect(result.current.sessionsByThread['thread-new']?.autoSelectSuppressed).toBe(false);
    expect(result.current.sessionsByThread['thread-new']?.selectedTaskId).toBe('t3');
  });
});
