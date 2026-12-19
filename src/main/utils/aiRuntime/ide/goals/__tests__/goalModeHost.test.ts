/**
 * goalModeHost 测试（宿主组装语义：挂载/复用/记账透传/恢复重挂）
 */

// info 内存 KnexDatabase 替身（沿用 goalModeStore.test 相同形态）
jest.mock('../../../../sqlite3/knex', () => {
  type Row = Record<string, unknown>;
  const tables = new Map<string, Row[]>();
  return {
    KnexDatabase: {
      register: () => undefined,
      create: async (props: { name: string }) => {
        if (!tables.has(props.name)) {
          tables.set(props.name, []);
        }
      },
      isHaveTable: async (name: string) => tables.has(name),
      insertSql: async (props: { name: string; data: Row }) => {
        (tables.get(props.name) ?? tables.set(props.name, []).get(props.name)!).push({ ...props.data });
        return 1;
      },
      updateSql: async (props: { name: string; id: string; data: Row }) => {
        const list = tables.get(props.name) ?? [];
        const idx = list.findIndex((r) => r.id === props.id);
        if (idx >= 0) {
          list[idx] = { ...list[idx], ...props.data };
        }
        return true;
      },
      getById: async (props: { name: string; id?: string }) => {
        return (tables.get(props.name) ?? []).find((r) => r.id === props.id);
      },
      getSql: async (props: {
        name: string;
        where?: unknown[];
        orderBy?: string[];
        pageSize?: number;
      }) => {
        const where = props.where ?? [];
        let list = [...(tables.get(props.name) ?? [])];
        list = list.filter((row) => {
          if (where.length === 2 && row[where[0] as string] !== where[1]) {
            return false;
          }
          return true;
        });
        if (props.orderBy?.[0] === 'created_at') {
          const desc = props.orderBy[1] === 'desc';
          list.sort((a, b) =>
            desc ? Number(b.created_at) - Number(a.created_at) : Number(a.created_at) - Number(b.created_at),
          );
        }
        return { total: list.length, list: list.slice(0, props.pageSize ?? 20) };
      },
      __tables: tables,
    },
  };
});

import {
  configureGoalModeHost,
  ensureGoalRuntimeForThread,
  getGoalModeRuntimeForThread,
  peekGoalModeStateForThread,
  accumulateThreadUsage,
  readGoalThreadUsageSnapshot,
  remountGoalForThread,
  disposeGoalThread,
} from '../goalModeHost';
import { buildGoalModeContextBlock } from '../goalInjection';
import {
  isGuidedGoalInterviewActive,
  startGuidedGoalInterview,
} from '../guidedGoalInterviewState';

describe('goalModeHost 宿主组装', () => {
  it('ensure 挂载后 peek/runtime 复用同实例', () => {
    const rt1 = ensureGoalRuntimeForThread('t-host-1', 'ws-1');
    const rt2 = getGoalModeRuntimeForThread('t-host-1');
    expect(rt2).not.toBeNull();
    expect(rt1).toBe(rt2);
    expect(peekGoalModeStateForThread('t-host-1')).toBeUndefined();
  });

  it('createGoal 经宿主 persist 落库（upsert 链路）', async () => {
    const rt = ensureGoalRuntimeForThread('t-host-2', 'ws-1');
    const state = await rt.createGoal({ objective: '宿主落库验证', tokenBudget: 100 });
    expect(state.goal.id).toBeTruthy();
    // info peekState 经宿主 getState 克隆返回
    expect(peekGoalModeStateForThread('t-host-2')?.goal.status).toBe('active');
  });

  it('goal_updated 推送线程、目标与完整状态', async () => {
    // info 注入事件推送替身，验证宿主 emit 透传 threadId/goal/state
    const emitGoalUpdated = jest.fn();
    configureGoalModeHost({ emitGoalUpdated });
    const rt = ensureGoalRuntimeForThread('t-host-emit', 'ws-emit');
    await rt.createGoal({ objective: '推送验证', tokenBudget: 100 });
    expect(emitGoalUpdated).toHaveBeenCalledWith(
      't-host-emit',
      expect.objectContaining({ objective: '推送验证', status: 'active' }),
      expect.objectContaining({ enabled: true, mode: 'active' }),
    );
    disposeGoalThread('t-host-emit');
    configureGoalModeHost({ emitGoalUpdated: () => undefined });
  });

  it('访谈态随目标落定结束，dispose 兜底清理', async () => {
    // info 访谈期间目标工具对模型可见；目标创建成功（goal_updated 携带状态）即收回
    startGuidedGoalInterview('t-host-interview');
    expect(isGuidedGoalInterviewActive('t-host-interview')).toBe(true);
    const rt = ensureGoalRuntimeForThread('t-host-interview', 'ws-interview');
    await rt.createGoal({ objective: '访谈收口验证' });
    expect(isGuidedGoalInterviewActive('t-host-interview')).toBe(false);
    // info 未收口直接销毁线程同样清理，防进程级集合无界增长
    startGuidedGoalInterview('t-host-interview-dispose');
    disposeGoalThread('t-host-interview-dispose');
    expect(isGuidedGoalInterviewActive('t-host-interview-dispose')).toBe(false);
    disposeGoalThread('t-host-interview');
  });

  it('usage 累计器：累加 + 快照读', () => {
    accumulateThreadUsage('t-host-usage', { input: 10, output: 5, cacheRead: 100, cacheWrite: 2 });
    accumulateThreadUsage('t-host-usage', { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 });
    const snap = readGoalThreadUsageSnapshot('t-host-usage');
    expect(snap.input).toBe(11);
    expect(snap.output).toBe(6);
    expect(snap.cacheRead).toBe(100);
    expect(snap.cacheWrite).toBe(2);
  });

  it('dispose 清挂载与累计器', () => {
    ensureGoalRuntimeForThread('t-host-3', 'ws-1');
    accumulateThreadUsage('t-host-3', { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 });
    disposeGoalThread('t-host-3');
    expect(getGoalModeRuntimeForThread('t-host-3')).toBeNull();
    expect(readGoalThreadUsageSnapshot('t-host-3').input).toBe(0);
  });
});

describe('goalModeHost 恢复重挂', () => {
  it('remount：持久层 active 行挂回内存', async () => {
    // info 先建 goal 并落库
    const rt = ensureGoalRuntimeForThread('t-host-remount', 'ws-remount');
    await rt.createGoal({ objective: '重挂验证' });
    // info 模拟重启：清内存挂载（dispose）后按持久层重挂
    disposeGoalThread('t-host-remount');
    configureGoalModeHost({});
    const remounted = await remountGoalForThread('t-host-remount', 'ws-remount');
    expect(remounted?.enabled).toBe(true);
    expect(remounted?.goal.objective).toBe('重挂验证');
    // info 重挂后 runtime 可用（记账态恢复）
    expect(getGoalModeRuntimeForThread('t-host-remount')).not.toBeNull();
  });

  it('remount：无挂载行返回 undefined', async () => {
    const remounted = await remountGoalForThread('t-host-none', 'ws-none');
    expect(remounted).toBeUndefined();
  });

  it('重启恢复不重复注入：重挂后上下文块仍只有一段', async () => {
    const rt = ensureGoalRuntimeForThread('t-host-remount-once', 'ws-remount-once');
    await rt.createGoal({ objective: '恢复注入验证', tokenBudget: 500 });
    disposeGoalThread('t-host-remount-once');
    const remounted = await remountGoalForThread('t-host-remount-once', 'ws-remount-once');
    const block = buildGoalModeContextBlock(remounted);
    expect(remounted?.goal.objective).toBe('恢复注入验证');
    expect(block.split('<goal-mode-context>')).toHaveLength(2);
    expect(block.split('恢复注入验证')).toHaveLength(2);
  });

  it('暂停态重启后可恢复：重挂保留 paused，resume 回 active', async () => {
    const rt = ensureGoalRuntimeForThread('t-host-paused-resume', 'ws-paused-resume');
    await rt.createGoal({ objective: '暂停恢复验证' });
    await rt.pauseGoal();
    disposeGoalThread('t-host-paused-resume');
    const remounted = await remountGoalForThread('t-host-paused-resume', 'ws-paused-resume');
    expect(remounted?.goal.status).toBe('paused');
    expect(remounted?.enabled).toBe(false);
    const resumed = await getGoalModeRuntimeForThread('t-host-paused-resume')!.resumeGoal();
    expect(resumed.goal.status).toBe('active');
    expect(resumed.enabled).toBe(true);
  });

  it('完成态重启后状态一致：重挂保留 complete', async () => {
    const rt = ensureGoalRuntimeForThread('t-host-complete-remount', 'ws-complete-remount');
    await rt.createGoal({ objective: '完成态验证' });
    await rt.completeGoalFromTool();
    disposeGoalThread('t-host-complete-remount');
    const remounted = await remountGoalForThread('t-host-complete-remount', 'ws-complete-remount');
    expect(remounted?.goal.status).toBe('complete');
    expect(remounted?.enabled).toBe(false);
  });

  it('中止后重启不恢复状态（无幽灵目标）', async () => {
    const rt = ensureGoalRuntimeForThread('t-host-abort-remount', 'ws-abort-remount');
    await rt.createGoal({ objective: '中止验证' });
    await rt.dropGoal();
    disposeGoalThread('t-host-abort-remount');
    const remounted = await remountGoalForThread('t-host-abort-remount', 'ws-abort-remount');
    expect(remounted).toBeUndefined();
  });
});
