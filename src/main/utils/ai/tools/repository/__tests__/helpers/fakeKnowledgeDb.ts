// info knowledge_jobs 内存数据库替身
// info 按 JobStore 使用的 SQL 形态在内存行数组上还原行为，供调度队列测试使用
import type { JobType } from '../../JobTypes';
import { JOB_TYPE_PRIORITY } from '../../JobTypes';

// info 原始行结构（列名保持 snake_case，与真实 SQLite SELECT * 一致）
export type FakeRow = Record<string, unknown>;

// info 语句执行结果
interface RunResult {
  changes: number;
}

// info 数据库替身接口
export interface FakeJobDatabase {
  pragma(sql: string): void;
  exec(sql: string): void;
  close(): void;
  prepare(sql: string): {
    run(...args: unknown[]): RunResult;
    all(...args: unknown[]): FakeRow[];
    get(...args: unknown[]): FakeRow | undefined;
  };
  reset(): void;
  rows(): FakeRow[];
  insertRaw(row: FakeRow): FakeRow;
  patch(id: string, changes: FakeRow): boolean;
  find(id: string): FakeRow | undefined;
}

// info 终态状态集合
const TERMINAL_STATUSES = ['completed', 'failed', 'cancelled'];

// info 解析字面量
function parseLiteral(raw: string): unknown {
  if (/^NULL$/i.test(raw)) return null;
  if (/^'.*'$/.test(raw)) return raw.slice(1, -1).replace(/''/g, "'");
  if (/^-?\d+(\.\d+)?$/.test(raw)) return Number(raw);
  return raw;
}

// info 解析 SET 赋值项，区分占位符与字面量
function parseAssignments(
  setPart: string,
): Array<{ column: string; placeholder: boolean; raw: string }> {
  return setPart
    .split(',')
    .map((segment) => {
      const parts = segment.split('=');
      const column = parts[0].trim();
      const raw = parts.slice(1).join('=').trim();
      return { column, placeholder: raw === '?', raw };
    })
    .filter((assignment) => assignment.column.length > 0);
}

// info 计算任务类型默认优先级
function defaultPriority(type: unknown): number {
  if (typeof type === 'string' && type in JOB_TYPE_PRIORITY) {
    return JOB_TYPE_PRIORITY[type as JobType];
  }
  return 0;
}

// info 补全行默认列
function normalizeRow(input: FakeRow): FakeRow {
  const createdAt = (input.created_at as number | undefined) ?? Date.now();
  return {
    id: String(input.id),
    type: input.type ?? 'scan',
    status: input.status ?? 'pending',
    base_id: input.base_id ?? 0,
    item_id: input.item_id ?? null,
    idempotency_key: input.idempotency_key ?? null,
    progress: input.progress ?? 0,
    priority: input.priority ?? defaultPriority(input.type),
    error: input.error ?? null,
    created_at: createdAt,
    updated_at: input.updated_at ?? createdAt,
    started_at: input.started_at ?? null,
    completed_at: input.completed_at ?? null,
    retry_count: input.retry_count ?? 0,
    max_retries: input.max_retries ?? 3,
    metadata: input.metadata ?? null,
  };
}

// info 任务排序：优先级降序、创建时间升序
function sortPending(rows: FakeRow[]): FakeRow[] {
  return [...rows].sort((a, b) => {
    const priorityDiff =
      ((b.priority as number) ?? 0) - ((a.priority as number) ?? 0);
    if (priorityDiff !== 0) return priorityDiff;
    return ((a.created_at as number) ?? 0) - ((b.created_at as number) ?? 0);
  });
}

// info 创建内存数据库
function buildDatabase(): FakeJobDatabase {
  let rows: FakeRow[] = [];

  // info 执行单条写语句
  const handleRun = (sql: string, args: unknown[]): RunResult => {
    if (/INSERT INTO knowledge_jobs/i.test(sql)) {
      const columnMatch = sql.match(/INSERT INTO knowledge_jobs\s*\(([^)]+)\)/i);
      const columns = columnMatch
        ? columnMatch[1].split(',').map((column) => column.trim())
        : [];
      const row: FakeRow = {};
      columns.forEach((column, index) => {
        row[column] = args[index];
      });
      rows.push(normalizeRow(row));
      return { changes: 1 };
    }

    // info 批量刷新心跳
    if (/UPDATE knowledge_jobs/i.test(sql) && /SET updated_at = \?/i.test(sql)) {
      const ids = args.slice(1).map((value) => String(value));
      let changes = 0;
      for (const row of rows) {
        if (row.status !== 'running') continue;
        if (!ids.includes(String(row.id))) continue;
        row.updated_at = args[0];
        changes++;
      }
      return { changes };
    }

    // info 滞留待处理取消
    if (
      /UPDATE knowledge_jobs/i.test(sql) &&
      /WHERE status = 'pending' AND updated_at < \?/i.test(sql)
    ) {
      const cutoff = args[args.length - 1] as number;
      let changes = 0;
      for (const row of rows) {
        if (row.status !== 'pending') continue;
        if (((row.updated_at as number) ?? 0) >= cutoff) continue;
        row.status = 'cancelled';
        row.error = args[0];
        row.updated_at = args[1];
        row.completed_at = args[2];
        changes++;
      }
      return { changes };
    }

    // info 终态按保留上限删除（需先于按保留期判断，避免误命中同含 COALESCE 的上限语句）
    if (/DELETE FROM knowledge_jobs/i.test(sql) && /id NOT IN/i.test(sql)) {
      const limit = args[0] as number;
      const terminal = rows
        .filter((row) => TERMINAL_STATUSES.includes(String(row.status)))
        .sort((a, b) => {
          const aStamp = (a.completed_at ?? a.updated_at ?? a.created_at) as number;
          const bStamp = (b.completed_at ?? b.updated_at ?? b.created_at) as number;
          return bStamp - aStamp;
        });
      const keepIds = new Set(
        terminal.slice(0, limit).map((row) => String(row.id)),
      );
      const before = rows.length;
      rows = rows.filter((row) => {
        if (!TERMINAL_STATUSES.includes(String(row.status))) return true;
        return keepIds.has(String(row.id));
      });
      return { changes: before - rows.length };
    }

    // info 终态按保留期删除
    if (/DELETE FROM knowledge_jobs/i.test(sql) && /COALESCE\(completed_at/i.test(sql)) {
      const cutoff = args[0] as number;
      const before = rows.length;
      rows = rows.filter((row) => {
        if (!TERMINAL_STATUSES.includes(String(row.status))) return true;
        const stamp = (row.completed_at ??
          row.updated_at ??
          row.created_at) as number;
        return stamp >= cutoff;
      });
      return { changes: before - rows.length };
    }

    // info 通用按 id 更新
    if (/UPDATE knowledge_jobs/i.test(sql)) {
      const whereMatch = sql.match(/WHERE id = \?/i);
      if (!whereMatch) return { changes: 0 };
      const id = String(args[args.length - 1]);
      const row = rows.find((item) => item.id === id);
      if (!row) return { changes: 0 };

      const setPart = sql.slice(
        sql.toUpperCase().indexOf('SET') + 3,
        sql.toUpperCase().indexOf('WHERE'),
      );
      let argIndex = 0;
      for (const assignment of parseAssignments(setPart)) {
        row[assignment.column] = assignment.placeholder
          ? args[argIndex++]
          : parseLiteral(assignment.raw);
      }
      return { changes: 1 };
    }

    return { changes: 0 };
  };

  // info 执行查询语句
  const handleAll = (sql: string, args: unknown[]): FakeRow[] => {
    // info 通道聚合：按知识库取最早排队时间
    if (/MIN\(created_at\) AS oldest_at/i.test(sql)) {
      const limit = args[args.length - 1] as number;
      const lanes = new Map<number, number>();
      for (const row of rows) {
        if (row.status !== 'pending') continue;
        const baseId = row.base_id as number;
        const createdAt = row.created_at as number;
        const current = lanes.get(baseId);
        if (current === undefined || createdAt < current) {
          lanes.set(baseId, createdAt);
        }
      }
      return Array.from(lanes.entries())
        .sort((a, b) => a[1] - b[1])
        .slice(0, limit)
        .map(([base_id, oldest_at]) => ({ base_id, oldest_at }));
    }

    // info 按状态汇总
    if (
      /SELECT status, COUNT\(\*\) AS count/i.test(sql) &&
      !/GROUP BY base_id, status/i.test(sql)
    ) {
      const counts = new Map<string, number>();
      for (const row of rows) {
        const status = String(row.status);
        counts.set(status, (counts.get(status) ?? 0) + 1);
      }
      return Array.from(counts.entries()).map(([status, count]) => ({
        status,
        count,
      }));
    }

    // info 按知识库与状态汇总
    if (/GROUP BY base_id, status/i.test(sql)) {
      const counts = new Map<string, { base_id: number; status: string; count: number }>();
      for (const row of rows) {
        if (row.status !== 'pending' && row.status !== 'running') continue;
        const key = `${row.base_id}:${row.status}`;
        const current = counts.get(key);
        if (current) {
          current.count++;
        } else {
          counts.set(key, {
            base_id: row.base_id as number,
            status: String(row.status),
            count: 1,
          });
        }
      }
      return Array.from(counts.values());
    }

    // info 按状态与知识库取待处理任务
    if (/WHERE status = \? AND base_id = \?/i.test(sql)) {
      const status = args[0];
      const baseId = args[1];
      const limit = args[2] as number;
      return rows
        .filter((row) => row.status === status && row.base_id === baseId)
        .sort((a, b) => {
          const priorityDiff =
            ((b.priority as number) ?? 0) - ((a.priority as number) ?? 0);
          if (priorityDiff !== 0) return priorityDiff;
          return ((a.created_at as number) ?? 0) - ((b.created_at as number) ?? 0);
        })
        .slice(0, limit)
        .map((row) => ({ ...row }));
    }

    // info 按状态取任务
    if (/WHERE status = \?/i.test(sql)) {
      const status = args[0];
      const limit = typeof args[1] === 'number' ? args[1] : undefined;
      let matched = rows.filter((row) => row.status === status);
      if (/ORDER BY created_at DESC/i.test(sql)) {
        matched = [...matched].sort(
          (a, b) => ((b.created_at as number) ?? 0) - ((a.created_at as number) ?? 0),
        );
      } else if (/ORDER BY priority DESC/i.test(sql)) {
        matched = sortPending(matched);
      }
      if (limit !== undefined) matched = matched.slice(0, limit);
      return matched.map((row) => ({ ...row }));
    }

    // info 按知识库取任务
    if (/WHERE base_id = \?/i.test(sql)) {
      const limit = args[1] as number;
      return rows
        .filter((row) => row.base_id === args[0])
        .sort((a, b) => ((b.created_at as number) ?? 0) - ((a.created_at as number) ?? 0))
        .slice(0, limit)
        .map((row) => ({ ...row }));
    }

    return [];
  };

  // info 执行单行查询
  const handleGet = (sql: string, args: unknown[]): FakeRow | undefined => {
    if (/WHERE id = \?/i.test(sql)) {
      const row = rows.find((item) => item.id === args[0]);
      return row ? { ...row } : undefined;
    }
    if (/WHERE idempotency_key = \?/i.test(sql)) {
      const matched = rows
        .filter((item) => item.idempotency_key === args[0])
        .sort((a, b) => ((b.created_at as number) ?? 0) - ((a.created_at as number) ?? 0));
      return matched[0] ? { ...matched[0] } : undefined;
    }
    return undefined;
  };

  return {
    pragma: () => undefined,
    exec: () => undefined,
    close: () => undefined,
    prepare: (sql: string) => ({
      run: (...args: unknown[]) => handleRun(sql, args),
      all: (...args: unknown[]) => handleAll(sql, args),
      get: (...args: unknown[]) => handleGet(sql, args),
    }),
    reset: () => {
      rows = [];
    },
    rows: () => rows.map((row) => ({ ...row })),
    insertRaw: (row: FakeRow) => {
      const normalized = normalizeRow(row);
      rows.push(normalized);
      return { ...normalized };
    },
    patch: (id: string, changes: FakeRow) => {
      const row = rows.find((item) => item.id === id);
      if (!row) return false;
      Object.assign(row, changes);
      return true;
    },
    find: (id: string) => {
      const row = rows.find((item) => item.id === id);
      return row ? { ...row } : undefined;
    },
  };
}

// info 模块级单例，保证 JobStore 构造与测试访问到同一个替身
let singleton: FakeJobDatabase | null = null;

// info 供 jest.mock 工厂调用
export function createFakeJobDatabase(): FakeJobDatabase {
  if (!singleton) {
    singleton = buildDatabase();
  }
  return singleton;
}

// info 供测试直接访问
export function getFakeJobDatabase(): FakeJobDatabase {
  if (!singleton) {
    throw new Error('fake knowledge db 尚未初始化');
  }
  return singleton;
}

// info 供测试重置单例（仅隔离场景使用）
export function resetFakeJobDatabase(): void {
  singleton = null;
}
