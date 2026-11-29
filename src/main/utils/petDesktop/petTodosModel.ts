/**
 * petTodosModel — 桌宠待办纯逻辑（类型 + 排序 + 提醒档位 + 入参校验）。
 *
 * 本模块不依赖 electron，可被主进程落盘层与渲染层提醒轮询共同复用：
 * 渲染层只负责轮询与呈现，档位判定与去重依据（firedTiers）在这里统一。
 */

/** 待办标题长度上限（超出截断） */
export const PET_TODO_TITLE_MAX = 80;

/** 未来到期提醒档位（从近到远；命中「剩余时间 <= 档位」的最紧一档） */
const FUTURE_TIERS: { tier: PetTodoTier; withinMs: number }[] = [
  { tier: '5m', withinMs: 5 * 60 * 1000 },
  { tier: '20m', withinMs: 20 * 60 * 1000 },
  { tier: '1h', withinMs: 60 * 60 * 1000 },
  { tier: '4h', withinMs: 4 * 60 * 60 * 1000 },
  { tier: '12h', withinMs: 12 * 60 * 60 * 1000 },
  { tier: '24h', withinMs: 24 * 60 * 60 * 1000 },
];

/** 逾期静默窗口（刚过期不追着提醒） */
const OVERDUE_GRACE_MS = 30 * 60 * 1000;

/** 逾期 30 分钟档与 6 小时档分界 */
const OVERDUE_SHORT_MS = 30 * 60 * 1000;
const OVERDUE_LONG_MS = 6 * 60 * 60 * 1000;

/** 逾期提醒上限（超过 7 天不再提醒，避免陈年待办反复打扰） */
const OVERDUE_MAX_MS = 7 * 24 * 60 * 60 * 1000;

/** 提醒档位 key（同一待办的同一档位只触发一次） */
export type PetTodoTier =
  | '24h'
  | '12h'
  | '4h'
  | '1h'
  | '20m'
  | '5m'
  | 'overdue-30m'
  | 'overdue-6h';

/** 待办条目 */
export interface PetTodo {
  /** 唯一 id */
  id: string;
  /** 标题 */
  title: string;
  /** 到期时间戳（毫秒；缺省表示无期限） */
  dueAt?: number;
  /** 是否已完成 */
  done: boolean;
  /** 创建时间戳 */
  createdAt: number;
  /** 更新时间戳 */
  updatedAt: number;
  /** 已触发的提醒档位（去重依据，持久化） */
  firedTiers?: PetTodoTier[];
}

/** 校验通过的待办输入 */
export interface PetTodoInput {
  /** 标题（已去空白并截断） */
  title: string;
  /** 到期时间戳（合法正数才保留） */
  dueAt?: number;
}

/** 入参校验结果 */
export type PetTodoInputResult =
  | { ok: true; value: PetTodoInput }
  | { ok: false; error: 'invalid-title' | 'invalid-due' };

/** 到期排序权重（无期限垫底） */
const dueWeight = (todo: PetTodo): number => todo.dueAt ?? Number.POSITIVE_INFINITY;

/**
 * 待办排序：未完成在前 → 同组内到期近的靠前 → 无期限垫底。
 * 同到期时间按创建时间升序，保证渲染顺序稳定。
 */
export const sortTodos = (list: readonly PetTodo[]): PetTodo[] =>
  list.slice().sort((a, b) => {
    if (a.done !== b.done) {
      return a.done ? 1 : -1;
    }
    const diff = dueWeight(a) - dueWeight(b);
    if (diff !== 0) {
      return diff;
    }
    return a.createdAt - b.createdAt;
  });

/**
 * 计算当前应触发的提醒档位（null=不触发）。
 *
 * 未来档位取「剩余时间 <= 档位」的最近一档（延迟恢复时只补最近一次，不刷屏）；
 * 逾期 30 分钟内静默，30 分钟至 6 小时为 overdue-30m，6 小时至 7 天为 overdue-6h；
 * 命中档位若已记录在 firedTiers 中则不再触发（同一档位去重）。
 */
export const pickDueReminder = (todo: PetTodo, now: number): PetTodoTier | null => {
  if (todo.done || typeof todo.dueAt !== 'number' || !Number.isFinite(todo.dueAt)) {
    return null;
  }
  /** 已触发档位集合 */
  const fired = new Set<PetTodoTier>(todo.firedTiers ?? []);
  /** 距到期剩余毫秒（负数表示已逾期） */
  const remainMs = todo.dueAt - now;
  /** 本次应触发档位 */
  let tier: PetTodoTier | null = null;
  if (remainMs > 0) {
    const hit = FUTURE_TIERS.find((item) => remainMs <= item.withinMs);
    tier = hit ? hit.tier : null;
  } else {
    /** 逾期时长 */
    const overdueMs = -remainMs;
    if (overdueMs > OVERDUE_MAX_MS || overdueMs < OVERDUE_GRACE_MS) {
      return null;
    }
    tier = overdueMs < OVERDUE_LONG_MS ? 'overdue-30m' : 'overdue-6h';
  }
  if (!tier || fired.has(tier)) {
    return null;
  }
  return tier;
};

/** 追加已触发档位（同档位幂等；返回新对象不改入参） */
export const markTodoTier = (todo: PetTodo, tier: PetTodoTier): PetTodo => {
  /** 既有档位 */
  const fired = todo.firedTiers ?? [];
  if (fired.includes(tier)) {
    return { ...todo };
  }
  return { ...todo, firedTiers: [...fired, tier] };
};

/** 校验并归一化待办入参（标题非空 + 截断；到期时间须为合法正数或空） */
export const validateTodoInput = (raw: unknown): PetTodoInputResult => {
  /** 入参记录（非对象按空处理） */
  const record = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  /** 归一化标题 */
  const title =
    typeof record.title === 'string' ? record.title.trim().slice(0, PET_TODO_TITLE_MAX) : '';
  if (!title) {
    return { ok: false, error: 'invalid-title' };
  }
  /** 到期时间（undefined/null 表示无期限） */
  const dueAt = record.dueAt;
  if (dueAt === undefined || dueAt === null) {
    return { ok: true, value: { title } };
  }
  if (typeof dueAt !== 'number' || !Number.isFinite(dueAt) || dueAt <= 0) {
    return { ok: false, error: 'invalid-due' };
  }
  return { ok: true, value: { title, dueAt } };
};
