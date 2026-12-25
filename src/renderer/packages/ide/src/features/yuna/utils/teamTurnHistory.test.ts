/**
 * teamTurnHistory 测试 — 历史团队轮次按消息锚点混排
 *
 * 覆盖：用户消息锚点 / assistant 锚点 / 原始请求回退 / skipLast / 无锚点 trailing。
 */
import {
  buildTeamSessionFromSnapshot,
  buildTeamTurnAnchors,
  createEmptyTeamTurnAnchors,
} from '../../../../../agent-chat/src/utils/teamTurnHistory';
import type { TeamSessionSnapshot } from '../../../../../agent-chat/src/hooks/teamSessionTypes';
import type { ChatMessage } from '../../../../../agent-chat/src/types/threadTypes';

/** 构造最小团队轮次快照 */
function buildTurn(overrides: Partial<TeamSessionSnapshot>): TeamSessionSnapshot {
  return {
    phase: 'delivering',
    tasks: [],
    planSummary: '',
    leaderMessage: '',
    reviewSummary: '',
    reviewVerdict: null,
    ...overrides,
  };
}

const messages: ChatMessage[] = [
  { id: 'u1', role: 'user', content: '第一轮需求' },
  { id: 'a1', role: 'assistant', content: '第一轮结果' },
  { id: 'u2', role: 'user', content: '第二轮需求' },
  { id: 'a2', role: 'assistant', content: '第二轮结果' },
];

describe('buildTeamTurnAnchors', () => {
  it('按用户消息 id 锚定对应轮次', () => {
    const turns = [
      buildTurn({ userMessageId: 'u1', assistantMessageId: 'a1' }),
      buildTurn({ userMessageId: 'u2', assistantMessageId: 'a2' }),
    ];
    const anchors = buildTeamTurnAnchors(turns, messages);
    expect(anchors.afterUserMessageId.get('u1')).toBe(turns[0]);
    expect(anchors.afterUserMessageId.get('u2')).toBe(turns[1]);
    expect(anchors.trailing).toEqual([]);
  });

  it('skipLast 跳过最新一轮（team 模式由实时会话渲染）', () => {
    const turns = [
      buildTurn({ userMessageId: 'u1' }),
      buildTurn({ userMessageId: 'u2' }),
    ];
    const anchors = buildTeamTurnAnchors(turns, messages, { skipLast: true });
    expect(anchors.afterUserMessageId.has('u1')).toBe(true);
    expect(anchors.afterUserMessageId.has('u2')).toBe(false);
  });

  it('用户消息 id 缺失时回退原始请求文本匹配', () => {
    const turns = [buildTurn({ originalUserRequest: '第一轮需求' })];
    const anchors = buildTeamTurnAnchors(turns, messages);
    expect(anchors.afterUserMessageId.get('u1')).toBe(turns[0]);
  });

  it('assistant 消息 id 可作前置锚点', () => {
    const turns = [buildTurn({ userMessageId: 'missing', assistantMessageId: 'a2' })];
    const anchors = buildTeamTurnAnchors(turns, messages);
    expect(anchors.beforeAssistantMessageId.get('a2')).toBe(turns[0]);
  });

  it('无任何锚点时落到 trailing', () => {
    const anchors = buildTeamTurnAnchors([buildTurn({})], messages);
    expect(anchors.trailing).toHaveLength(1);
  });

  it('空轮次返回空锚点集合', () => {
    expect(buildTeamTurnAnchors([], messages)).toEqual(createEmptyTeamTurnAnchors());
  });
});

describe('buildTeamSessionFromSnapshot', () => {
  it('还原历史只读会话：不重建审批提案，未完成任务收敛为失败', () => {
    const session = buildTeamSessionFromSnapshot(
      buildTurn({
        phase: 'proposing',
        pendingProposalId: 'p1',
        tasks: [
          {
            id: 't1',
            expertId: 'frontend-1',
            expertName: '前端专家',
            roleType: 'frontend',
            description: '实现登录页',
            status: 'in_progress',
            dependencies: [],
            acceptanceCriteria: [],
          },
        ],
        leaderMessage: '团队计划摘要',
        timelineEntries: [{ id: 'card-1', kind: 'task_card', taskId: 't1' }],
      })
    );
    expect(session.planProposal).toBeNull();
    expect(session.tasks[0]?.status).toBe('failed');
    expect(session.timelineEntries[0]?.kind).toBe('leader_message');
    expect(session.autoSelectSuppressed).toBe(true);
  });
});
