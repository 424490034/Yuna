/**
 * saTeamNotify.test.ts - 团队任务终态系统通知测试
 * 覆盖：帧解析门禁、终态文案、状态变化去重、重启首帧抑制、broadcastSaTeamEvent 接线。
 * @jest-environment node
 */

// info electron 桩：捕获 Notification 实例并记录调用，避免真实弹窗
jest.mock('electron', () => {
  const instances: Array<{ title: string; body: string; show: jest.Mock; on: jest.Mock }> = [];
  class Notification {
    title: string;
    body: string;
    show = jest.fn();
    on = jest.fn();
    constructor(options: { title: string; body: string }) {
      this.title = options.title;
      this.body = options.body;
      instances.push(this);
    }
  }
  return {
    Notification,
    __notificationInstances: instances,
    app: { getPath: () => '/tmp' },
    ipcMain: {
      on: () => {},
      handle: () => {},
      removeHandler: () => {},
      removeAllListeners: () => {},
    },
  };
});

import {
  buildTaskNotifyBody,
  evaluateTaskNotify,
  notifySaTeamTask,
  parseTeamTaskFrame,
  resetSaTeamNotifyForTest,
} from '../saTeamNotify';
import { broadcastSaTeamEvent } from '../teamIpc';

/** electron 桩引用（取捕获的 Notification 实例列表） */
const electronMock = jest.requireMock('electron') as {
  __notificationInstances: Array<{ title: string; body: string; show: jest.Mock; on: jest.Mock }>;
};

/** 构造一帧 team/task 推送（可用覆写替换任意字段） */
const frame = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  type: 'team/task',
  teamId: 'sa-group:12',
  task: { id: 't-1', title: '交付报告', status: 'completed' },
  ...overrides,
});

describe('parseTeamTaskFrame 帧解析门禁', () => {
  it('合法 sa-group 任务帧正常解析', () => {
    expect(parseTeamTaskFrame(frame())).toEqual({
      teamId: 'sa-group:12',
      taskId: 't-1',
      status: 'completed',
      title: '交付报告',
    });
  });

  it('非 team/task 帧拒绝', () => {
    expect(parseTeamTaskFrame(frame({ type: 'sa-team:subscribed' }))).toBeNull();
  });

  it('非 sa-group 命名空间拒绝', () => {
    expect(parseTeamTaskFrame(frame({ teamId: 'ide-thread:abc' }))).toBeNull();
  });

  it('坏任务体（缺 task / 缺 id）拒绝', () => {
    expect(parseTeamTaskFrame(frame({ task: undefined }))).toBeNull();
    expect(parseTeamTaskFrame(frame({ task: { title: 'x', status: 'completed' } }))).toBeNull();
  });
});

describe('buildTaskNotifyBody 终态文案', () => {
  it('completed / failed 文案带任务名', () => {
    expect(buildTaskNotifyBody('completed', '交付报告')).toBe('✅ 任务完成：交付报告');
    expect(buildTaskNotifyBody('failed', '交付报告')).toBe('❌ 任务失败：交付报告');
  });

  it('非终态返回 null', () => {
    expect(buildTaskNotifyBody('in_progress', '交付报告')).toBeNull();
    expect(buildTaskNotifyBody('pending', '交付报告')).toBeNull();
  });
});

describe('evaluateTaskNotify 状态变化去重', () => {
  beforeEach(() => {
    resetSaTeamNotifyForTest();
  });

  it('重启后首帧只登记不通知', () => {
    expect(evaluateTaskNotify(frame())).toBeNull();
  });

  it('同一状态重复广播不重发', () => {
    evaluateTaskNotify(frame({ task: { id: 't-1', title: 'A', status: 'pending' } }));
    expect(evaluateTaskNotify(frame({ task: { id: 't-1', title: 'A', status: 'pending' } }))).toBeNull();
  });

  it('pending → completed 状态变化时返回完成文案', () => {
    evaluateTaskNotify(frame({ task: { id: 't-1', title: 'A', status: 'pending' } }));
    expect(evaluateTaskNotify(frame())).toBe('✅ 任务完成：交付报告');
  });

  it('completed → failed 变化返回失败文案', () => {
    evaluateTaskNotify(frame());
    expect(evaluateTaskNotify(frame({ task: { id: 't-1', title: 'A', status: 'failed' } }))).toBe(
      '❌ 任务失败：A',
    );
  });

  it('completed 后再次 completed（中间无变化）不重发', () => {
    evaluateTaskNotify(frame({ task: { id: 't-1', title: 'A', status: 'in_progress' } }));
    evaluateTaskNotify(frame());
    expect(evaluateTaskNotify(frame())).toBeNull();
  });

  it('非 sa-group 命名空间始终不通知', () => {
    expect(evaluateTaskNotify(frame({ teamId: 'ide-thread:abc' }))).toBeNull();
  });
});

describe('broadcastSaTeamEvent 接线', () => {
  beforeEach(() => {
    resetSaTeamNotifyForTest();
    electronMock.__notificationInstances.length = 0;
  });

  it('终态广播触发一次系统通知（团队任务 / ✅ 文案 / show 调用）', () => {
    evaluateTaskNotify(frame({ task: { id: 't-1', title: 'A', status: 'pending' } }));
    broadcastSaTeamEvent(frame());
    const list = electronMock.__notificationInstances;
    expect(list).toHaveLength(1);
    expect(list[0].title).toBe('团队任务');
    expect(list[0].body).toBe('✅ 任务完成：交付报告');
    expect(list[0].show).toHaveBeenCalledTimes(1);
  });

  it('同一终态重复广播不重复弹', () => {
    evaluateTaskNotify(frame({ task: { id: 't-1', title: 'A', status: 'in_progress' } }));
    broadcastSaTeamEvent(frame());
    broadcastSaTeamEvent(frame());
    expect(electronMock.__notificationInstances).toHaveLength(1);
  });

  it('非任务帧与首帧不弹通知', () => {
    broadcastSaTeamEvent({ type: 'sa-team:subscribed' });
    broadcastSaTeamEvent(frame());
    expect(electronMock.__notificationInstances).toHaveLength(0);
  });

  it('notifySaTeamTask 对 failed 广播弹失败通知', () => {
    evaluateTaskNotify(frame());
    notifySaTeamTask(frame({ task: { id: 't-1', title: 'A', status: 'failed' } }));
    const list = electronMock.__notificationInstances;
    expect(list).toHaveLength(1);
    expect(list[0].body).toBe('❌ 任务失败：A');
  });
});
