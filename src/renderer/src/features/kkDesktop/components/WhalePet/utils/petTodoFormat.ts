/**
 * petTodoFormat — 待办展示与提醒文案纯函数（时间格式化 / 档位文案 / 提醒正文）。
 *
 * 主进程只负责落盘与档位判定，文案与展示口径统一在渲染层，便于单测与调整措辞。
 */
import type { PetTodo, PetTodoTier } from '../../../../../../../main/utils/petDesktop/petTodosModel';

/** 到期展示结果 */
export interface PetTodoDueText {
  /** 展示文案（无期限为空串） */
  text: string;
  /** 是否已逾期（未完成过期项视觉标记依据） */
  overdue: boolean;
}

/** 将毫秒钟粒度格式化为「M 月 D 日 HH:mm」（本地时区） */
const formatDateTime = (timestamp: number): string => {
  const date = new Date(timestamp);
  /** 补零小时 */
  const hour = `${date.getHours()}`.padStart(2, '0');
  /** 补零分钟 */
  const minute = `${date.getMinutes()}`.padStart(2, '0');
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日 ${hour}:${minute}`;
};

/** 将毫秒时长格式化为「x 天/y 小时/z 分钟」 */
const formatSpan = (ms: number): string => {
  /** 剩余分钟数（向下取整） */
  const minutes = Math.max(1, Math.floor(ms / 60_000));
  if (minutes < 60) {
    return `${minutes} 分钟`;
  }
  /** 剩余小时数 */
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours} 小时`;
  }
  return `${Math.floor(hours / 24)} 天`;
};

/** 到期时间展示（过期项标记 overdue；无期限返回空文案） */
export const formatTodoDue = (dueAt?: number, now: number = Date.now()): PetTodoDueText => {
  if (typeof dueAt !== 'number' || !Number.isFinite(dueAt)) {
    return { text: '', overdue: false };
  }
  const overdue = dueAt <= now;
  if (overdue) {
    return { text: `已逾期 ${formatSpan(now - dueAt)}`, overdue: true };
  }
  return { text: `${formatDateTime(dueAt)}（剩 ${formatSpan(dueAt - now)}）`, overdue: false };
};

/** 提醒档位文案（气泡/念出共用） */
const TIER_TEXT: Record<PetTodoTier, string> = {
  '24h': '还有一天到期',
  '12h': '还有半天到期',
  '4h': '还有 4 小时到期',
  '1h': '还有 1 小时到期',
  '20m': '还有 20 分钟到期',
  '5m': '还有 5 分钟到期',
  'overdue-30m': '已经逾期啦',
  'overdue-6h': '逾期很久了',
};

/** 提醒正文（气泡与念出共用一个句子） */
export const buildTodoReminderText = (todo: PetTodo, tier: PetTodoTier): string =>
  `待办提醒：${todo.title}，${TIER_TEXT[tier]}`;

/** 会话级去重键（同一待办同一档位只提醒一次） */
export const todoReminderKey = (todoId: string, tier: PetTodoTier): string => `${todoId}:${tier}`;

/** 时间戳转 datetime-local 输入值（本地时区，精确到分钟） */
export const toDateTimeLocalValue = (timestamp: number): string => {
  const date = new Date(timestamp);
  /** 补零两位 */
  const pad = (value: number): string => `${value}`.padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

/** datetime-local 输入值转时间戳（空/非法返回 null） */
export const fromDateTimeLocalValue = (value: string): number | null => {
  if (!value.trim()) {
    return null;
  }
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : null;
};

/** 本次轮询应提醒的待办 */
export interface PetTodoDueHit {
  /** 命中的待办 */
  todo: PetTodo;
  /** 命中的提醒档位 */
  tier: PetTodoTier;
}

/**
 * 收集本轮应提醒的条目：按档位判定（pickDueReminder 已含持久化去重），
 * 再按会话级已提醒集合过滤，且同一待办本轮最多命中一条。
 */
export const collectDueHits = (
  todos: readonly PetTodo[],
  now: number,
  firedKeys: ReadonlySet<string>,
  pickReminder: (todo: PetTodo, nowMs: number) => PetTodoTier | null,
): PetTodoDueHit[] => {
  /** 输出命中 */
  const hits: PetTodoDueHit[] = [];
  for (const todo of todos) {
    const tier = pickReminder(todo, now);
    if (!tier || firedKeys.has(todoReminderKey(todo.id, tier))) {
      continue;
    }
    hits.push({ todo, tier });
  }
  return hits;
};
