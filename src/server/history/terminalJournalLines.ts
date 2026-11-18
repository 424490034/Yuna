import {
  isTerminalTaskStatus,
  type TerminalJournalEntry,
  type TerminalTaskStatus,
} from '../core/history';
import type { TaskDto } from '../core/types';

/** journal 记录版本 */
export const JOURNAL_VERSION = 1;

/** 终态记录行 */
export interface TerminalLine {
  /** 版本 */
  version: number;
  /** 行类型 */
  kind: 'terminal';
  /** 任务标识 */
  gid: string;
  /** 终态 */
  status: TerminalTaskStatus;
  /** 终态发生时间 */
  occurredAt: number;
  /** 任务快照 */
  task: TaskDto;
}

/** 已应用记录行 */
export interface AppliedLine {
  /** 版本 */
  version: number;
  /** 行类型 */
  kind: 'applied';
  /** 任务标识 */
  gid: string;
  /** 应用时间 */
  appliedAt: number;
}

/** journal 行 */
export type JournalLine = TerminalLine | AppliedLine;

/**
 * 判断值是否为普通对象
 * @param value 待判断值
 * @returns 是否普通对象
 */
const isObject = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
};

/**
 * 读取非空字符串
 * @param value 待判断值
 * @returns 字符串或 undefined
 */
const readString = (value: unknown): string | undefined => {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
};

/**
 * 读取有限数字
 * @param value 待判断值
 * @returns 数字或 undefined
 */
const readNumber = (value: unknown): number | undefined => {
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : undefined;
};

/**
 * 解析任务快照，保证恢复数据可用于历史写入
 * @param value 待判断值
 * @returns 任务快照或 null
 */
const parseTask = (value: unknown): TaskDto | null => {
  if (!isObject(value)) {
    return null;
  }
  if (
    typeof value.gid !== 'string' ||
    !value.gid ||
    typeof value.status !== 'string' ||
    typeof value.name !== 'string' ||
    typeof value.dir !== 'string' ||
    typeof value.totalLength !== 'number' ||
    typeof value.completedLength !== 'number' ||
    !Array.isArray(value.files)
  ) {
    return null;
  }
  return value as unknown as TaskDto;
};

/**
 * 解析单行 journal
 * @param raw 原始行
 * @returns 行记录或 null
 */
export const parseJournalLine = (raw: string): JournalLine | null => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObject(parsed) || parsed.version !== JOURNAL_VERSION) {
    return null;
  }
  const gid = readString(parsed.gid);
  if (!gid) {
    return null;
  }
  if (parsed.kind === 'applied') {
    return {
      version: JOURNAL_VERSION,
      kind: 'applied',
      gid,
      appliedAt: readNumber(parsed.appliedAt) ?? 0,
    };
  }
  if (
    parsed.kind !== 'terminal' ||
    typeof parsed.status !== 'string' ||
    !isTerminalTaskStatus(parsed.status)
  ) {
    return null;
  }
  const occurredAt = readNumber(parsed.occurredAt);
  const task = parseTask(parsed.task);
  if (
    occurredAt === undefined ||
    !task ||
    task.gid !== gid ||
    !isTerminalTaskStatus(task.status) ||
    task.status !== parsed.status
  ) {
    return null;
  }
  return {
    version: JOURNAL_VERSION,
    kind: 'terminal',
    gid,
    status: parsed.status,
    occurredAt,
    task,
  };
};

/**
 * 构造终态行
 * @param entry 终态记录
 * @returns 终态行
 */
export const toTerminalLine = (entry: TerminalJournalEntry): TerminalLine => ({
  version: JOURNAL_VERSION,
  kind: 'terminal',
  gid: entry.gid,
  status: entry.status,
  occurredAt: entry.occurredAt,
  task: entry.task,
});

/**
 * 序列化 journal 行
 * @param line 行记录
 * @returns 带换行的 JSON 文本
 */
export const serializeJournalLine = (line: JournalLine): string => {
  return `${JSON.stringify(line)}\n`;
};
