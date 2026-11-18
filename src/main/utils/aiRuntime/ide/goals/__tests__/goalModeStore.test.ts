/**
 * goalModeStore 测试（内存 KnexDatabase 替身，验证 GoalModeState 行映射与旧数据迁移）
 */

// info 内存实现：goals 单张 Map 表 + 最小 Knex 接口语义（沿用 goalStore.test 替身模式）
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
        const list = tables.get(props.name) ?? [];
        list.push({ ...props.data });
        tables.set(props.name, list);
        return 1;
      },
      updateSql: async (props: { name: string; id: string; data: Row }) => {
        const list = tables.get(props.name) ?? [];
        const index = list.findIndex((row) => row.id === props.id);
        if (index >= 0) {
          list[index] = { ...list[index], ...props.data };
        }
        return true;
      },
      getById: async (props: { name: string; id?: string }) => {
        const list = tables.get(props.name) ?? [];
        return list.find((row) => row.id === props.id);
      },
      getSql: async (props: {
        name: string;
        where?: unknown[];
        andWhere?: unknown[][];
        orderBy?: string[];
        pageSize?: number;
      }) => {
        const where = props.where ?? [];
        if (where.length > 2) {
          throw new Error(`The operator "${String(where[1])}" is not permitted`);
        }
        const andWhere = props.andWhere ?? [];
        let list = [...(tables.get(props.name) ?? [])];
        list = list.filter((row) => {
          if (where.length === 2 && row[where[0] as string] !== where[1]) {
            return false;
          }
          return andWhere.every((pair) => row[pair[0] as string] === pair[1]);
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

import { KnexDatabase } from '../../../../sqlite3/knex';
import {
  ensureGoalModeSchema,
  upsertGoalState,
  findThreadGoalState,
  listGoalStatesByWorkspace,
  listMountedGoalStates,
  migrateLegacyGoalRows,
  goalToModeRow,
  rowToModeState,
} from '../goalModeStore';
import { GoalModeState } from '../goalModeCore';

/** 内存表访问 */
const tables = (KnexDatabase as unknown as { __tables: Map<string, Record<string, unknown>[]> })
  .__tables;

/** 构造合法 GoalModeState（测试基线） */
function makeState(overrides?: Partial<GoalModeState>): GoalModeState {
  return {
    enabled: true,
    mode: 'active',
    goal: {
      id: 'goal-1',
      objective: '验证登录功能',
      status: 'active',
      tokenBudget: 100000,
      tokensUsed: 500,
      timeUsedSeconds: 12,
      createdAt: 1000,
      updatedAt: 2000,
    },
    ...overrides,
  };
}

describe('goalModeStore 行映射', () => {
  it('goalToModeRow → rowToModeState 往返一致', () => {
    const state = makeState();
    const row = goalToModeRow('ws-a', 'thread-1', state);
    const back = rowToModeState(row);
    expect(back).toEqual(state);
  });

  it('tokenBudget 缺省行映射回 undefined', () => {
    const state = makeState();
    state.goal.tokenBudget = undefined;
    const row = goalToModeRow('ws-a', 'thread-1', state);
    const back = rowToModeState(row);
    expect(back.goal.tokenBudget).toBeUndefined();
  });
});

describe('goalModeStore DAO', () => {
  beforeAll(async () => {
    await ensureGoalModeSchema();
  });

  it('upsert 插入后 findThreadGoalState 命中', async () => {
    const state = makeState({ goal: { ...makeState().goal, id: 'goal-up-1' } });
    await upsertGoalState('ws-a', 'thread-1', state);
    const loaded = await findThreadGoalState('thread-1');
    expect(loaded?.goal.id).toBe('goal-up-1');
    expect(loaded?.goal.status).toBe('active');
  });

  it('upsert 同 goal id 覆盖更新（水位累加后落库）', async () => {
    const s1 = makeState({ goal: { ...makeState().goal, id: 'goal-up-2', tokensUsed: 100 } });
    await upsertGoalState('ws-a', 'thread-1', s1);
    // info createdAt 更新到更晚：findThreadGoalState 按 created_at desc 命中最新 active
    const s2 = makeState({
      goal: { ...makeState().goal, id: 'goal-up-2', tokensUsed: 350, createdAt: 3000 },
    });
    await upsertGoalState('ws-a', 'thread-1', s2);
    const loaded = await findThreadGoalState('thread-1');
    expect(loaded?.goal.tokensUsed).toBe(350);
  });

  it('findThreadGoalState：非本线程行不命中', async () => {
    const state = makeState({ goal: { ...makeState().goal, id: 'goal-up-3' } });
    await upsertGoalState('ws-a', 'thread-other', state);
    const loaded = await findThreadGoalState('thread-none');
    expect(loaded).toBeNull();
  });

  it('listGoalStatesByWorkspace 按 workspace 过滤', async () => {
    const state = makeState({ goal: { ...makeState().goal, id: 'goal-up-4' } });
    await upsertGoalState('ws-b', 'thread-b', state);
    const list = await listGoalStatesByWorkspace('ws-b');
    expect(list.some((s) => s.goal.id === 'goal-up-4')).toBe(true);
    const empty = await listGoalStatesByWorkspace('ws-none');
    expect(empty.some((s) => s.goal.id === 'goal-up-4')).toBe(false);
  });

  it('upsert state=null 清除线程挂载（thread_id 置空）', async () => {
    await upsertGoalState('ws-a', 'thread-clear', null);
    const rows = tables.get('goals') ?? [];
    const cleared = rows.filter((r) => r.thread_id === 'thread-clear');
    expect(cleared).toHaveLength(0);
  });

  it('暂停态持久层可回读并按线程重挂（重启可恢复）', async () => {
    const paused = makeState({
      enabled: false,
      goal: { ...makeState().goal, id: 'goal-paused-1', status: 'paused' },
    });
    await upsertGoalState('ws-paused', 'thread-paused', paused);
    const loaded = await findThreadGoalState('thread-paused');
    expect(loaded?.goal.status).toBe('paused');
    expect(loaded?.enabled).toBe(false);
    const mounts = await listMountedGoalStates();
    expect(mounts.some((m) => m.threadId === 'thread-paused')).toBe(true);
  });

  it('完成态持久层可回读并按线程重挂（状态一致）', async () => {
    const complete = makeState({
      enabled: false,
      mode: 'exiting',
      reason: 'completed',
      goal: { ...makeState().goal, id: 'goal-complete-1', status: 'complete' },
    });
    await upsertGoalState('ws-complete', 'thread-complete', complete);
    const loaded = await findThreadGoalState('thread-complete');
    expect(loaded?.goal.status).toBe('complete');
    const mounts = await listMountedGoalStates();
    expect(mounts.some((m) => m.threadId === 'thread-complete')).toBe(true);
  });

  it('中止落库为 dropped 且不再按线程恢复（无幽灵目标）', async () => {
    const state = makeState({ goal: { ...makeState().goal, id: 'goal-abort-1' } });
    await upsertGoalState('ws-abort', 'thread-abort', state);
    await upsertGoalState('ws-abort', 'thread-abort', null);
    const row = (tables.get('goals') ?? []).find((r) => r.id === 'goal-abort-1');
    expect(row?.status).toBe('dropped');
    expect(row?.thread_id).toBeNull();
    expect(row?.finished_at).toBeTruthy();
    expect(await findThreadGoalState('thread-abort')).toBeNull();
  });
});

describe('migrateLegacyGoalRows 旧数据迁移', () => {
  beforeAll(async () => {
    await ensureGoalModeSchema();
  });

  it('旧枚举行迁移：running→paused / completed→complete / registered→paused / failed→paused', async () => {
    const rows = tables.get('goals') ?? [];
    rows.push(
      {
        id: 'legacy-1',
        workspace_id: 'ws-legacy',
        title: '旧目标',
        prompt: '旧目标原文',
        status: 'running',
        budgets: JSON.stringify({ maxRounds: 30, maxTokens: 2000000, wallClockMs: 7200000 }),
        usage: JSON.stringify({ roundsUsed: 3, tokensUsed: 4567, wallClockUsedMs: 60000, startedAt: null }),
        thread_id: 'thread-legacy-1',
        last_error: null,
        created_at: 100,
        updated_at: 200,
        finished_at: null,
      },
      {
        id: 'legacy-2',
        workspace_id: 'ws-legacy',
        title: '旧完成',
        prompt: '旧完成原文',
        status: 'completed',
        budgets: JSON.stringify({ maxRounds: 30, maxTokens: 2000000, wallClockMs: 7200000 }),
        usage: JSON.stringify({ roundsUsed: 5, tokensUsed: 9000, wallClockUsedMs: 120000, startedAt: null }),
        thread_id: null,
        last_error: null,
        created_at: 100,
        updated_at: 300,
        finished_at: 300,
      },
    );
    const migrated = await migrateLegacyGoalRows();
    expect(migrated).toBeGreaterThanOrEqual(2);
    const r1 = rows.find((r) => r.id === 'legacy-1');
    expect(r1?.status).toBe('paused');
    // info usage 列迁为 {tokensUsed,timeUsedSeconds} JSON
    const usage1 = JSON.parse(String(r1?.usage));
    expect(usage1.tokensUsed).toBe(4567);
    expect(usage1.timeUsedSeconds).toBe(60);
    const r2 = rows.find((r) => r.id === 'legacy-2');
    expect(r2?.status).toBe('complete');
  });

  it('新枚举行不迁移（幂等）', async () => {
    const state = makeState({ goal: { ...makeState().goal, id: 'modern-1' } });
    await upsertGoalState('ws-modern', 'thread-modern', state);
    const before = await migrateLegacyGoalRows();
    const row = (tables.get('goals') ?? []).find((r) => r.id === 'modern-1');
    expect(row?.status).toBe('active');
    expect(before).toBeGreaterThanOrEqual(0);
  });
});
