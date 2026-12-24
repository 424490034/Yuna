/**
 * restoreTeamSession workflow 重建测试 — 多智能体详情空白修复
 *
 * 验证：快照含 transcript 时恢复后 roleWorkflowByTaskId 非空，
 * 详情面板数据源（workflow.messages / item.result）有内容。
 * restoreTeamSession 是 useTeamSession 内部回调，这里通过 renderHook 驱动真实路径。
 */
import { renderHook, act } from '@testing-library/react';
import { useTeamSession } from '../../../../../../agent-chat/src/hooks/useTeamSession';

describe('restoreTeamSession workflow 重建', () => {
  it('快照含 transcript 时恢复后 roleWorkflowByTaskId 有对应条目且 messages 非空', () => {
    const { result } = renderHook(() => useTeamSession());

    act(() => {
      result.current.restoreTeamSession('thread-x', {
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
            acceptanceCriteria: [],
            result: '已完成登录页',
            transcript: ['阅读现有代码结构。', '实现登录表单组件并自测通过。'],
          },
          {
            id: 'rev1-t2',
            expertId: 'reviewer-1',
            expertName: '评审专家',
            roleType: 'reviewer',
            description: '交付评审',
            status: 'completed',
            dependencies: ['rev1-t1'],
            acceptanceCriteria: [],
            result: '评审通过',
            transcript: ['代码质量达标，评审通过'],
          },
        ],
        planSummary: '分工计划',
        leaderMessage: '团队完成交付',
        reviewSummary: '评审通过',
        reviewVerdict: 'approved',
        finalSummary: '【最终交付】完成',
        originalUserRequest: '实现登录页',
      });
    });

    const session = result.current.sessionsByThread['thread-x'];
    expect(session).toBeDefined();

    // info 核心：roleWorkflowByTaskId 恢复非空（修复前恒 {}）
    const w1 = session.roleWorkflowByTaskId['rev1-t1'];
    expect(w1).toBeDefined();
    expect(w1.messages.length).toBeGreaterThan(0);
    expect(w1.messages[0].role).toBe('assistant');
    expect(w1.messages[0].content).toContain('登录表单');
    expect(w1.awaitingReply).toBe(false);

    // info workflow 为详情面板数据源，其内容可渲染
    expect(w1.messages[0].content.length).toBeGreaterThan(0);

    // info 评审角色恢复且 reviewerTaskId 回填（评审摘要与 workflow 关联）
    const w2 = session.roleWorkflowByTaskId['rev1-t2'];
    expect(w2).toBeDefined();
    expect(w2.roleKind).toBe('reviewer');
    expect(session.reviewerTaskId).toBe('rev1-t2');
    expect(session.reviewVerdict).toBe('approved');
    // info 原始请求随快照恢复：team 模式下用于判定最新持久化轮是否由实时会话承载
    expect(session.originalUserRequest).toBe('实现登录页');
  });

  it('快照无 transcript（旧格式）时恢复不崩溃，workflow 为空但 result 兜底展示', () => {
    const { result } = renderHook(() => useTeamSession());

    act(() => {
      result.current.restoreTeamSession('thread-y', {
        phase: 'delivering',
        tasks: [
          {
            id: 'rev1-t1',
            expertId: 'e1',
            expertName: '专家A',
            roleType: 'backend',
            description: '任务A',
            status: 'completed',
            dependencies: [],
            acceptanceCriteria: [],
            result: '旧会话结果摘要',
          },
        ],
        planSummary: '',
        leaderMessage: '',
        reviewSummary: '',
        reviewVerdict: null,
      });
    });

    const session = result.current.sessionsByThread['thread-y'];
    expect(session).toBeDefined();
    // info 旧格式无 transcript：workflow 空（与修复前一致），但 tasks[0].result 仍作兜底
    expect(Object.keys(session.roleWorkflowByTaskId)).toHaveLength(0);
    expect(session.tasks[0].result).toBe('旧会话结果摘要');
    expect(session.tasks[0].logs).toContain('旧会话结果摘要');
  });
});
