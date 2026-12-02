/**
 * petTodosStore — 桌宠待办文件读写（userData/pet-todos/<petId>.json）。
 *
 * 每个实例独立文件，写入走「临时文件 + rename」保证原子性；
 * 读取时逐条归一化，文件缺失/损坏/实例 id 非法统一按空列表兜底。
 */
import { app } from 'electron';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { PetTodo, PetTodoTier } from './petTodosModel';

/** 待办目录名（userData 下） */
const PET_TODO_DIR_NAME = 'pet-todos';

/** 单实例待办上限（超出丢弃最旧项） */
const MAX_TODOS_PER_PET = 200;

/** 实例 id 形状（防目录穿越） */
const PET_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

/** 合法提醒档位清单（盘上脏值过滤用） */
const VALID_TIERS: ReadonlySet<string> = new Set<PetTodoTier>([
  '24h',
  '12h',
  '4h',
  '1h',
  '20m',
  '5m',
  'overdue-30m',
  'overdue-6h',
]);

/** 待办文件结构 */
interface PetTodoFile {
  /** 待办列表 */
  todos: PetTodo[];
}

/** 获取待办存储目录 */
export const getPetTodoDir = (): string => path.join(app.getPath('userData'), PET_TODO_DIR_NAME);

/** 实例 id 是否合法 */
export const isValidPetId = (petId: string): boolean => PET_ID_PATTERN.test(petId);

/** 待办文件绝对路径（实例 id 非法返回 null） */
const todoFilePath = (petId: string): string | null =>
  isValidPetId(petId) ? path.join(getPetTodoDir(), `${petId}.json`) : null;

/** 归一化单条待办（非法条目返回 null） */
const normalizeTodo = (raw: unknown): PetTodo | null => {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const record = raw as Record<string, unknown>;
  /** 唯一 id */
  const id = typeof record.id === 'string' ? record.id.trim() : '';
  /** 标题 */
  const title = typeof record.title === 'string' ? record.title.trim() : '';
  if (!id || !title) {
    return null;
  }
  /** 创建/更新时间 */
  const createdAt =
    typeof record.createdAt === 'number' && Number.isFinite(record.createdAt) ? record.createdAt : 0;
  const updatedAt =
    typeof record.updatedAt === 'number' && Number.isFinite(record.updatedAt)
      ? record.updatedAt
      : createdAt;
  /** 归一化条目 */
  const todo: PetTodo = {
    id,
    title,
    done: record.done === true,
    createdAt,
    updatedAt,
  };
  if (typeof record.dueAt === 'number' && Number.isFinite(record.dueAt) && record.dueAt > 0) {
    todo.dueAt = record.dueAt;
  }
  if (Array.isArray(record.firedTiers)) {
    /** 合法档位列表（脏值丢弃） */
    const tiers = (record.firedTiers as unknown[]).filter(
      (item): item is PetTodoTier => typeof item === 'string' && VALID_TIERS.has(item),
    );
    if (tiers.length > 0) {
      todo.firedTiers = tiers;
    }
  }
  return todo;
};

/** 读取实例待办（文件缺失/损坏/实例 id 非法均返回空列表） */
export const readTodoFile = async (petId: string): Promise<PetTodo[]> => {
  /** 目标文件路径 */
  const file = todoFilePath(petId);
  if (!file) {
    return [];
  }
  try {
    /** 文件原文 */
    const text = await fs.readFile(file, 'utf-8');
    /** 解析结果 */
    const parsed = JSON.parse(text) as PetTodoFile;
    if (!parsed || !Array.isArray(parsed.todos)) {
      return [];
    }
    return parsed.todos.map(normalizeTodo).filter((item): item is PetTodo => item !== null);
  } catch {
    return [];
  }
};

/** 原子写入实例待办（临时文件 + rename；超上限保留前 MAX 条，调用方负责顺序） */
export const writeTodoFile = async (petId: string, todos: PetTodo[]): Promise<boolean> => {
  /** 目标文件路径 */
  const file = todoFilePath(petId);
  if (!file) {
    return false;
  }
  /** 临时文件（同目录，rename 不跨设备） */
  const temp = path.join(
    path.dirname(file),
    `.${path.basename(file, '.json')}.${randomUUID().slice(0, 8)}.tmp`,
  );
  /** 裁剪到上限 */
  const trimmed = todos.length > MAX_TODOS_PER_PET ? todos.slice(0, MAX_TODOS_PER_PET) : todos;
  try {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(temp, JSON.stringify({ todos: trimmed }), 'utf-8');
    await fs.rename(temp, file);
    return true;
  } catch {
    await fs.rm(temp, { force: true }).catch(() => undefined);
    return false;
  }
};
