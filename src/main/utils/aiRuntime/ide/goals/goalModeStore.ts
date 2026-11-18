/**
 * goalModeStore — goals 表 ↔ GoalModeState 映射 DAO（IDE GoalModeState 持久化落位）
 * 复用既有 goals 表结构，语义重映射（PAR-66）：prompt 列直存 objective；
 * budgets 列存 {tokenBudget}；usage 列存 {tokensUsed,timeUsedSeconds}；status 换 IDE 枚举
 */

import { KnexDatabase } from '../../../sqlite3/knex';
import type { KnexCreateProps } from '../../../sqlite3/knex';
import {
  Goal,
  GoalModeState,
  GoalStatus,
} from './goalModeCore';

/** goals 表名 */
const GOALS_TABLE = 'goals';

/** 参与新记账态查询的状态集合 */
const ACTIVE_STATUSES: ReadonlyArray<GoalStatus> = ['active', 'budget-limited'];

/** 可重挂状态集合（重启后恢复状态条、恢复与续跑入口） */
const MOUNTABLE_STATUSES: ReadonlyArray<GoalStatus> = [
  'active',
  'budget-limited',
  'paused',
  'complete',
];

/** 旧枚举 → 新枚举一次性迁移映射 */
const LEGACY_STATUS_MAP: Readonly<Record<string, GoalStatus>> = {
  registered: 'paused',
  running: 'paused',
  failed: 'paused',
  completed: 'complete',
};

/** 旧枚举集合（迁移扫描谓词） */
const LEGACY_STATUSES: ReadonlySet<string> = new Set(
  Object.keys(LEGACY_STATUS_MAP),
);

/** goals 表建表定义（与既有 goalStore 同构；thread_id 列保留线程挂载） */
function goalsTableProps(): KnexCreateProps {
  return {
    name: GOALS_TABLE,
    callback: (table) => {
      table.string('id').primary();
      table.string('workspace_id').notNullable();
      table.string('title').notNullable();
      table.text('prompt').notNullable();
      table.string('status').notNullable();
      table.text('budgets').notNullable();
      table.text('usage').notNullable();
      table.string('thread_id');
      table.text('last_error');
      table.integer('created_at').notNullable();
      table.integer('updated_at').notNullable();
      table.integer('finished_at');
      table.index(['workspace_id', 'status']);
    },
    columns: [
      {
        name: GOALS_TABLE,
        columnName: 'thread_id',
        definition: (t) => t.string('thread_id'),
      },
    ],
  };
}

/** 惰性建表单例（失败重置允许重试） */
let ensureSchemaPromise: Promise<void> | null = null;

/**
 * 确保 goals 表存在（幂等；与 connect 时序解耦）
 */
export function ensureGoalModeSchema(): Promise<void> {
  if (!ensureSchemaPromise) {
    ensureSchemaPromise = (async () => {
      if (!(await KnexDatabase.isHaveTable(GOALS_TABLE))) {
        await KnexDatabase.create(goalsTableProps());
      }
    })().catch((err) => {
      ensureSchemaPromise = null;
      throw err;
    });
  }
  return ensureSchemaPromise;
}

/**
 * GoalModeState → goals 写库行（新语义映射）
 * @param workspaceId 工作区身份键
 * @param threadId 挂载线程（null 清除挂载）
 * @param state 模式状态
 */
export function goalToModeRow(
  workspaceId: string,
  threadId: string | null,
  state: GoalModeState,
): Record<string, unknown> {
  return {
    id: state.goal.id,
    workspace_id: workspaceId,
    title: state.goal.objective.slice(0, 60),
    prompt: state.goal.objective,
    status: state.goal.status,
    budgets: JSON.stringify(
      state.goal.tokenBudget === undefined
        ? {}
        : { tokenBudget: state.goal.tokenBudget },
    ),
    usage: JSON.stringify({
      tokensUsed: state.goal.tokensUsed,
      timeUsedSeconds: state.goal.timeUsedSeconds,
    }),
    thread_id: threadId,
    last_error: null,
    created_at: state.goal.createdAt,
    updated_at: state.goal.updatedAt,
    finished_at:
      state.goal.status === 'complete' || state.goal.status === 'dropped'
        ? state.goal.updatedAt
        : null,
  };
}

/**
 * goals 行 → GoalModeState（新语义映射）
 * @param row 数据库行
 */
export function rowToModeState(row: Record<string, unknown>): GoalModeState {
  const budgets = parseJsonColumn(row.budgets) as { tokenBudget?: number };
  const usage = parseJsonColumn(row.usage) as {
    tokensUsed?: number;
    timeUsedSeconds?: number;
  };
  const goal: Goal = {
    id: String(row.id),
    objective: String(row.prompt),
    status: String(row.status) as GoalStatus,
    tokenBudget: budgets.tokenBudget,
    tokensUsed: Number(usage.tokensUsed ?? 0),
    timeUsedSeconds: Number(usage.timeUsedSeconds ?? 0),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
  const enabled = ACTIVE_STATUSES.includes(goal.status);
  return {
    enabled,
    mode: 'active',
    goal,
  };
}

/** JSON 列解析（损坏抛错不静默） */
function parseJsonColumn(raw: unknown): unknown {
  if (typeof raw !== 'string') {
    throw new Error('goals 行损坏');
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error('goals 行损坏');
  }
}

/**
 * 写入/更新线程挂载的 goal 档案（按 id upsert；state=null 清除该线程全部挂载）
 * @param workspaceId 工作区身份键
 * @param threadId 挂载线程
 * @param state 模式状态（null 清除）
 */
export async function upsertGoalState(
  workspaceId: string,
  threadId: string,
  state: GoalModeState | null,
): Promise<void> {
  await ensureGoalModeSchema();
  if (!state) {
    const rows = await KnexDatabase.getSql<Record<string, unknown>>({
      name: GOALS_TABLE,
      where: ['thread_id', threadId],
      page: 1,
      pageSize: 100,
    });
    // info 中止为终态：清线程挂载并落 dropped，避免 /goal list 出现 paused 幽灵目标
    const finishedAt = Date.now();
    for (const row of rows.list) {
      await KnexDatabase.updateSql({
        name: GOALS_TABLE,
        id: String(row.id),
        data: {
          thread_id: null,
          status: 'dropped',
          updated_at: finishedAt,
          finished_at: finishedAt,
        },
      });
    }
    return;
  }
  const data = goalToModeRow(workspaceId, threadId, state);
  const existing = await KnexDatabase.getById<Record<string, unknown>>({
    name: GOALS_TABLE,
    id: data.id as string,
  });
  if (existing) {
    await KnexDatabase.updateSql({ name: GOALS_TABLE, id: data.id as string, data });
    return;
  }
  await KnexDatabase.insertSql({ name: GOALS_TABLE, data });
}

/**
 * 查线程可重挂的 goal（active/budget-limited/paused/complete 最新返回）
 * @param threadId 线程 id
 */
export async function findThreadGoalState(
  threadId: string,
): Promise<GoalModeState | null> {
  await ensureGoalModeSchema();
  // info DAO 无 whereIn/orWhere 面：按线程取全部挂载行后内存过滤可重挂态（避免 status 多值 AND 歧义）
  const result = await KnexDatabase.getSql<Record<string, unknown>>({
    name: GOALS_TABLE,
    where: ['thread_id', threadId],
    orderBy: ['created_at', 'desc'],
    page: 1,
    pageSize: 20,
  });
  const hit = result.list.find((row) =>
    MOUNTABLE_STATUSES.includes(String(row.status) as GoalStatus),
  );
  return hit ? rowToModeState(hit) : null;
}

/**
 * 列出工作区全部 goal 档案（/goal list 数据源）
 * @param workspaceId 工作区身份键
 */
export async function listGoalStatesByWorkspace(
  workspaceId: string,
): Promise<GoalModeState[]> {
  await ensureGoalModeSchema();
  const result = await KnexDatabase.getSql<Record<string, unknown>>({
    name: GOALS_TABLE,
    where: ['workspace_id', workspaceId],
    orderBy: ['created_at', 'desc'],
    page: 1,
    pageSize: 200,
  });
  return result.list.map(rowToModeState);
}

/**
 * 查指定 goal 档案（/goal show 数据源）
 * @param goalId goal id
 */
export async function getGoalStateById(
  goalId: string,
): Promise<GoalModeState | null> {
  await ensureGoalModeSchema();
  const row = await KnexDatabase.getById<Record<string, unknown>>({
    name: GOALS_TABLE,
    id: goalId,
  });
  return row ? rowToModeState(row) : null;
}

/**
 * 列出全部可重挂行（goalBoot 恢复扫描数据源，每线程仅取最新一条）
 * @returns 线程 id / 工作区键 / 模式态 三元组（active/budget-limited/paused/complete）
 */
export async function listMountedGoalStates(): Promise<
  Array<{ threadId: string; workspaceId: string; state: GoalModeState }>
> {
  await ensureGoalModeSchema();
  const result = await KnexDatabase.getSql<Record<string, unknown>>({
    name: GOALS_TABLE,
    orderBy: ['created_at', 'desc'],
    page: 1,
    pageSize: 1000,
  });
  const out: Array<{ threadId: string; workspaceId: string; state: GoalModeState }> = [];
  const seenThreads = new Set<string>();
  for (const row of result.list) {
    const status = String(row.status);
    const threadId = row.thread_id === null || row.thread_id === undefined ? null : String(row.thread_id);
    if (!threadId || seenThreads.has(threadId)) {
      continue;
    }
    if (!MOUNTABLE_STATUSES.includes(status as GoalStatus)) {
      continue;
    }
    seenThreads.add(threadId);
    out.push({
      threadId,
      workspaceId: String(row.workspace_id),
      state: rowToModeState(row),
    });
  }
  return out;
}

/**
 * 一次性迁移旧枚举行（registered/running/failed→paused、completed→complete；
 * budgets/usage 列换新语义）。幂等：新枚举行跳过
 */
export async function migrateLegacyGoalRows(): Promise<number> {
  await ensureGoalModeSchema();
  const result = await KnexDatabase.getSql<Record<string, unknown>>({
    name: GOALS_TABLE,
    page: 1,
    pageSize: 10000,
  });
  let migrated = 0;
  for (const row of result.list) {
    const status = String(row.status);
    if (!LEGACY_STATUSES.has(status)) {
      continue;
    }
    const usage = parseJsonColumn(row.usage) as {
      tokensUsed?: number;
      wallClockUsedMs?: number;
    };
    const legacyTokens = Number(usage.tokensUsed ?? 0);
    const legacyWallMs = Number(usage.wallClockUsedMs ?? 0);
    await KnexDatabase.updateSql({
      name: GOALS_TABLE,
      id: String(row.id),
      data: {
        status: LEGACY_STATUS_MAP[status],
        budgets: JSON.stringify({}),
        usage: JSON.stringify({
          tokensUsed: legacyTokens,
          timeUsedSeconds: Math.floor(legacyWallMs / 1000),
        }),
        thread_id: row.thread_id ?? null,
        updated_at: Date.now(),
      },
    });
    migrated += 1;
  }
  return migrated;
}
