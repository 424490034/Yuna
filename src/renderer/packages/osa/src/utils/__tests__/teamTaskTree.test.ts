import type { TeamTaskView } from '../../types';
import {
  flattenTeamTaskTree,
  formatOwnerPath,
  formatTeamTaskActivityTime,
  formatTeamTaskDependencies,
  formatTeamTaskStatus,
  formatTeamTaskTime,
  memberWorkloadRows,
  shouldRefreshTeamBoard,
  taskDetailLines,
  type OwnerPathContext,
} from '../teamTaskTree';

// 构造一条默认任务，便于各用例只写差异字段
function makeTask(id: string, overrides: Partial<TeamTaskView> = {}): TeamTaskView {
  return {
    id,
    title: `任务 ${id}`,
    detail: '',
    status: 'pending',
    dependsOn: [],
    revision: 1,
    updatedAt: 1,
    ...overrides,
  };
}

// 本群成员：34 是协调者，12 是 member-1，56 是 member-2
const OWNER_CONTEXT: OwnerPathContext = {
  memberIds: [12, 34, 56],
  leadId: 34,
  botNames: { 12: '开发助手', 34: '调度员', 56: '测试助手' },
};

describe('flattenTeamTaskTree', () => {
  it('按父子关系扁平化并带出深度，兄弟按创建时间与编号自然排序', () => {
    const tasks = [
      makeTask('task-10', { createdAt: 3 }),
      makeTask('task-4', { createdAt: 4, parentTaskId: 'task-1' }),
      makeTask('task-2', { createdAt: 2 }),
      makeTask('task-5', { createdAt: 5, parentTaskId: 'task-3' }),
      makeTask('task-3', { createdAt: 3, parentTaskId: 'task-1' }),
      makeTask('task-1', { createdAt: 1 }),
    ];

    const flat = flattenTeamTaskTree(tasks);

    expect(flat.map((node) => [node.task.id, node.depth])).toEqual([
      ['task-1', 0],
      ['task-3', 1],
      ['task-5', 2],
      ['task-4', 1],
      ['task-2', 0],
      ['task-10', 0],
    ]);
  });

  it('创建时间相同时按任务编号自然序排列', () => {
    const tasks = [
      makeTask('task-10', { createdAt: 1 }),
      makeTask('task-2', { createdAt: 1 }),
      makeTask('task-1', { createdAt: 1 }),
    ];

    expect(flattenTeamTaskTree(tasks).map((node) => node.task.id)).toEqual(['task-1', 'task-2', 'task-10']);
  });

  it('父任务缺失或已删除的孤立任务提升为顶层', () => {
    const tasks = [
      makeTask('task-1', { createdAt: 1 }),
      makeTask('task-2', { createdAt: 2, parentTaskId: 'task-404' }),
      makeTask('task-3', { createdAt: 3, parentTaskId: 'task-2' }),
      makeTask('task-4', { createdAt: 4, parentTaskId: 'task-1', deleted: true }),
      makeTask('task-5', { createdAt: 5, parentTaskId: 'task-4' }),
    ];

    const flat = flattenTeamTaskTree(tasks);

    expect(flat.map((node) => [node.task.id, node.depth])).toEqual([
      ['task-1', 0],
      ['task-2', 0],
      ['task-3', 1],
      ['task-5', 0],
    ]);
  });

  it('父子指向成环时断开为顶层且每个任务只出现一次', () => {
    const tasks = [
      makeTask('task-1', { createdAt: 1, parentTaskId: 'task-2' }),
      makeTask('task-2', { createdAt: 2, parentTaskId: 'task-1' }),
      makeTask('task-3', { createdAt: 3, parentTaskId: 'task-1' }),
    ];

    const flat = flattenTeamTaskTree(tasks);

    expect(flat.map((node) => node.task.id).sort()).toEqual(['task-1', 'task-2', 'task-3']);
    expect(flat).toHaveLength(3);
    expect(flat.every((node) => node.depth === 0)).toBe(true);
  });
});

describe('formatOwnerPath', () => {
  it('把 sub: 路径首段翻译成成员称呼并保留后续嵌套段', () => {
    expect(formatOwnerPath('sub:12/sub-1', OWNER_CONTEXT)).toBe('member-1 / sub-1');
    expect(formatOwnerPath('sub:12/sub-2/sub-1', OWNER_CONTEXT)).toBe('member-1 / sub-2 / sub-1');
    expect(formatOwnerPath('sub:34/sub-1', OWNER_CONTEXT)).toBe('lead / sub-1');
    expect(formatOwnerPath('sub:56/sub-1', OWNER_CONTEXT)).toBe('member-2 / sub-1');
  });

  it('找不到根成员时回退原始 owner 串', () => {
    expect(formatOwnerPath('sub:999/sub-1', OWNER_CONTEXT)).toBe('sub:999/sub-1');
    expect(formatOwnerPath('sub:12', OWNER_CONTEXT)).toBe('member-1');
    expect(formatOwnerPath('sub:12//sub-1', OWNER_CONTEXT)).toBe('sub:12//sub-1');
  });

  it('普通 Bot id 映射成成员称呼并附真实名字，真实名字保持可读', () => {
    expect(formatOwnerPath('12', OWNER_CONTEXT)).toBe('member-1（开发助手）');
    expect(formatOwnerPath('34', OWNER_CONTEXT)).toBe('lead（调度员）');
    expect(formatOwnerPath('lead', OWNER_CONTEXT)).toBe('lead');
    expect(formatOwnerPath('member-1', OWNER_CONTEXT)).toBe('member-1');
    expect(formatOwnerPath('代码助手', OWNER_CONTEXT)).toBe('代码助手');
    expect(formatOwnerPath('', OWNER_CONTEXT)).toBe('');
  });

  it('没有提供 Bot 名字时只显示成员称呼', () => {
    expect(formatOwnerPath('56', { memberIds: [12, 34, 56], leadId: 34 })).toBe('member-2');
  });
});

describe('任务文案与时间格式', () => {
  it('状态值转中文文案', () => {
    expect(formatTeamTaskStatus('pending')).toBe('待认领');
    expect(formatTeamTaskStatus('in_progress')).toBe('进行中');
    expect(formatTeamTaskStatus('completed')).toBe('已完成');
  });

  it('依赖列表拼接为可读文案，空列表返回空串', () => {
    expect(formatTeamTaskDependencies(['task-1', 'task-2'])).toBe('依赖 task-1、task-2');
    expect(formatTeamTaskDependencies(['task-3'])).toBe('依赖 task-3');
    expect(formatTeamTaskDependencies([])).toBe('');
    expect(formatTeamTaskDependencies(undefined)).toBe('');
  });

  it('最近活动时间按距今区间生成人可读文案', () => {
    const now = new Date(2026, 11, 24, 8, 0, 0).getTime();

    expect(formatTeamTaskActivityTime(now - 30_000, now)).toBe('刚刚');
    expect(formatTeamTaskActivityTime(now - 5 * 60_000, now)).toBe('5 分钟前');
    expect(formatTeamTaskActivityTime(now - 3 * 3_600_000, now)).toBe('3 小时前');
    expect(formatTeamTaskActivityTime(now - 2 * 86_400_000, now)).toBe('2 天前');
    expect(formatTeamTaskActivityTime(now - 8 * 86_400_000, now)).toBe(formatTeamTaskTime(now - 8 * 86_400_000));
    expect(formatTeamTaskActivityTime(0, now)).toBe('未知时间');
  });

  it('完整时间包含年月日与时分的两位补零', () => {
    const date = new Date(2026, 0, 2, 3, 4, 5).getTime();

    expect(formatTeamTaskTime(date)).toBe('2026-01-02 03:04:05');
    expect(formatTeamTaskTime(0)).toBe('');
  });
});

describe('shouldRefreshTeamBoard', () => {
  it('只对本团队且 type 以 team/ 开头的帧返回真', () => {
    expect(shouldRefreshTeamBoard({ teamId: 'sa-group:1', type: 'team/task' }, 'sa-group:1')).toBe(true);
    expect(shouldRefreshTeamBoard({ teamId: 'sa-group:2', type: 'team/task' }, 'sa-group:1')).toBe(false);
    expect(shouldRefreshTeamBoard({ teamId: 'sa-group:1', type: 'chat/message' }, 'sa-group:1')).toBe(false);
    expect(shouldRefreshTeamBoard({ teamId: 'sa-group:1' }, 'sa-group:1')).toBe(false);
    expect(shouldRefreshTeamBoard(null, 'sa-group:1')).toBe(false);
    expect(shouldRefreshTeamBoard('team/task', 'sa-group:1')).toBe(false);
  });
});

describe('memberWorkloadRows', () => {
  it('按根成员汇总进行中与待认领，子代理归到根成员', () => {
    const tasks = [
      makeTask('task-1', { status: 'in_progress', owner: '12' }),
      makeTask('task-2', { status: 'pending', owner: 'sub:12/sub-1' }),
      makeTask('task-3', { status: 'pending', owner: '56' }),
      makeTask('task-4', { status: 'completed', owner: '34' }),
    ];
    const rows = memberWorkloadRows(tasks, OWNER_CONTEXT);
    expect(rows).toEqual([
      { label: 'member-1（开发助手）', doing: 1, pending: 1 },
      { label: 'member-2（测试助手）', doing: 0, pending: 1 },
    ]);
  });

  it('无任务的成员与未认领任务不出现', () => {
    const tasks = [
      makeTask('task-1', { status: 'pending', owner: '' }),
      makeTask('task-2', { status: 'completed', owner: '12' }),
    ];
    expect(memberWorkloadRows(tasks, OWNER_CONTEXT)).toEqual([]);
  });
});

describe('taskDetailLines', () => {
  it('整理详情全文、创建者、创建时间、写范围与依赖的当前状态', () => {
    const createdAt = new Date(2026, 0, 2, 3, 4, 5).getTime();
    const task = makeTask('task-2', {
      detail: '先出线框\n再补交互说明',
      createdBy: 'sub:12/sub-1',
      createdAt,
      writeScopes: ['work/src', 'work/docs'],
      dependsOn: ['task-1', 'task-9'],
    });
    const tasks = [makeTask('task-1', { status: 'in_progress' }), makeTask('task-9', { deleted: true })];

    expect(taskDetailLines(task, tasks, OWNER_CONTEXT)).toEqual([
      { label: '详情', lines: ['先出线框\n再补交互说明'] },
      { label: '创建者', lines: ['member-1 / sub-1'] },
      { label: '创建时间', lines: [formatTeamTaskTime(createdAt)] },
      { label: '写范围', lines: ['work/src', 'work/docs'] },
      { label: '依赖', lines: ['task-1 · 进行中', 'task-9 · 状态未知'] },
    ]);
  });

  it('空详情与空写范围不出现，缺省字段给兜底值，依赖编号去空格后查状态', () => {
    const task = makeTask('task-3', { detail: '   ', createdAt: 0, writeScopes: ['  '], dependsOn: ['', ' task-1 '] });
    const tasks = [makeTask('task-1', { status: 'completed' })];

    expect(taskDetailLines(task, tasks, OWNER_CONTEXT)).toEqual([
      { label: '创建者', lines: ['未记录'] },
      { label: '创建时间', lines: ['未知时间'] },
      { label: '依赖', lines: ['task-1 · 已完成'] },
    ]);
  });
});
