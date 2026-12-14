/**
 * goalRpcHost 接线测试：命令识别 + 处理分流（appendAssistant 回调收到结果文本）
 */

// info 内存 KnexDatabase mock（本测试只验证宿主分流不验证库语义）
jest.mock('../../../../sqlite3/knex', () => ({
  KnexDatabase: {
    register: () => undefined,
    create: async () => undefined,
    isHaveTable: async () => true,
    insertSql: async () => 1,
    getById: async () => undefined,
    getSql: async () => ({ total: 0, list: [] }),
    updateSql: async () => true,
  },
}));

import { handleGoalCommand, isGoalCommandText } from '../goalRpcHost';
import { initGoalCommandHost } from '../goalRpcHost';

// info 命令层 deps 注入（runtimeFor 返回 null → start/stop/resume 提示未就绪；usage/list 走通）
beforeAll(() => {
  initGoalCommandHost({
    runtimeFor: () => null,
    workspaceIdFor: () => 'ws-host',
    listStates: async () => [],
    getStateById: async () => null,
  });
});

describe('isGoalCommandText', () => {
  it('goal 前缀命中', () => {
    expect(isGoalCommandText('/goal list')).toBe(true);
    expect(isGoalCommandText('/goal')).toBe(true);
  });

  it('非 goal 前缀不命中', () => {
    expect(isGoalCommandText('普通消息')).toBe(false);
    expect(isGoalCommandText('/goals list')).toBe(false);
    expect(isGoalCommandText('')).toBe(false);
  });
});

describe('handleGoalCommand', () => {
  it('非 goal 命令返回 false 且不落库', async () => {
    const appended: string[] = [];
    const handled = await handleGoalCommand({
      text: '普通消息',
      threadId: 't1',
      appendAssistant: (t) => appended.push(t),
    });
    expect(handled).toBe(false);
    expect(appended).toHaveLength(0);
  });

  it('goal 命令执行并把结果文本交给 appendAssistant', async () => {
    const appended: string[] = [];
    const handled = await handleGoalCommand({
      text: '/goal',
      threadId: 't1',
      appendAssistant: (t) => appended.push(t),
    });
    expect(handled).toBe(true);
    expect(appended).toHaveLength(1);
    // info 裸 /goal 输出用法提示
    expect(appended[0]).toContain('/goal <目标描述>');
  });

  it('list 命令在无目标时输出空态文案', async () => {
    const appended: string[] = [];
    await handleGoalCommand({
      text: '/goal list',
      threadId: 't1',
      appendAssistant: (t) => appended.push(t),
    });
    expect(appended[0]).toContain('暂无目标');
  });
});
