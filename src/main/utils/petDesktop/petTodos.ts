/**
 * petTodos — 桌宠待办 CRUD（基于 petTodosStore 落盘）。
 *
 * 纯逻辑（排序 / 提醒档位 / 入参校验）在 petTodosModel，文件读写与归一化在 petTodosStore；
 * 本模块只做 CRUD 编排、id 生成与写入后的排序裁剪。
 */
import { randomUUID } from 'node:crypto';
import {
  markTodoTier,
  sortTodos,
  validateTodoInput,
  type PetTodo,
  type PetTodoInputResult,
  type PetTodoTier,
} from './petTodosModel';
import { isValidPetId, readTodoFile, writeTodoFile } from './petTodosStore';

export {
  markTodoTier,
  PET_TODO_TITLE_MAX,
  pickDueReminder,
  sortTodos,
  validateTodoInput,
} from './petTodosModel';
export type { PetTodo, PetTodoInputResult, PetTodoTier } from './petTodosModel';

/** 更新入参 */
export interface PetTodoUpdateInput {
  /** 新标题 */
  title?: unknown;
  /** 新到期时间（null 表示清除） */
  dueAt?: unknown;
  /** 是否已完成 */
  done?: unknown;
  /** 标记已触发档位 */
  markFiredTier?: unknown;
}

/** 操作结果 */
export type PetTodoResult<T> = { ok: true; todo: T } | { ok: false; error: string };

/** 待办下标（未找到返回 -1） */
const indexOfTodo = (list: PetTodo[], id: string): number => list.findIndex((item) => item.id === id);

/** 落盘（写入前排序，保证文件内即有序且裁剪优先丢弃已完成项） */
const persist = (petId: string, list: PetTodo[]): Promise<boolean> =>
  writeTodoFile(petId, sortTodos(list));

/** 列出实例待办（排序后返回） */
export const listTodos = async (petId: string): Promise<PetTodo[]> => {
  /** 实例 id 归一化 */
  const key = petId.trim();
  if (!isValidPetId(key)) {
    return [];
  }
  return sortTodos(await readTodoFile(key));
};

/** 新增待办 */
export const createTodo = async (
  petId: string,
  input: unknown,
): Promise<PetTodoResult<PetTodo>> => {
  /** 实例 id 归一化 */
  const key = petId.trim();
  if (!isValidPetId(key)) {
    return { ok: false, error: 'invalid-pet-id' };
  }
  /** 入参校验 */
  const validated: PetTodoInputResult = validateTodoInput(input);
  if (!validated.ok) {
    return { ok: false, error: validated.error };
  }
  /** 当前时间戳 */
  const now = Date.now();
  /** 新待办 */
  const todo: PetTodo = {
    id: randomUUID(),
    title: validated.value.title,
    done: false,
    createdAt: now,
    updatedAt: now,
  };
  if (validated.value.dueAt !== undefined) {
    todo.dueAt = validated.value.dueAt;
  }
  /** 既有列表 */
  const list = await readTodoFile(key);
  list.push(todo);
  if (!(await persist(key, list))) {
    return { ok: false, error: 'write-failed' };
  }
  return { ok: true, todo };
};

/** 更新待办（标题/到期/完成态/已触发档位；未知 id 返回 not-found） */
export const updateTodo = async (
  petId: string,
  id: string,
  patch: PetTodoUpdateInput,
): Promise<PetTodoResult<PetTodo>> => {
  /** 实例 id 归一化 */
  const key = petId.trim();
  if (!isValidPetId(key)) {
    return { ok: false, error: 'invalid-pet-id' };
  }
  /** 既有列表与目标下标 */
  const list = await readTodoFile(key);
  const index = indexOfTodo(list, id);
  if (index < 0) {
    return { ok: false, error: 'not-found' };
  }
  /** 归一化后的目标条目 */
  let next: PetTodo = { ...list[index] };
  if (patch.title !== undefined) {
    /** 标题校验结果（到期沿用当前值，避免只改标题时被判非法） */
    const validated = validateTodoInput({ title: patch.title, dueAt: next.dueAt });
    if (!validated.ok) {
      return { ok: false, error: validated.error };
    }
    next = { ...next, title: validated.value.title };
  }
  if (patch.dueAt === null) {
    delete next.dueAt;
    // info 到期变更视为新一轮提醒周期，清空已触发档位
    delete next.firedTiers;
  } else if (patch.dueAt !== undefined) {
    /** 到期校验结果 */
    const validated = validateTodoInput({ title: next.title, dueAt: patch.dueAt });
    if (!validated.ok) {
      return { ok: false, error: validated.error };
    }
    if (validated.value.dueAt !== next.dueAt) {
      next = { ...next, dueAt: validated.value.dueAt };
      delete next.firedTiers;
    }
  }
  if (patch.done !== undefined) {
    next = { ...next, done: patch.done === true };
  }
  if (typeof patch.markFiredTier === 'string') {
    next = markTodoTier(next, patch.markFiredTier as PetTodoTier);
  }
  next.updatedAt = Date.now();
  list[index] = next;
  if (!(await persist(key, list))) {
    return { ok: false, error: 'write-failed' };
  }
  return { ok: true, todo: next };
};

/** 删除待办（幂等：不存在也返回成功） */
export const deleteTodo = async (
  petId: string,
  id: string,
): Promise<{ ok: true } | { ok: false; error: string }> => {
  /** 实例 id 归一化 */
  const key = petId.trim();
  if (!isValidPetId(key)) {
    return { ok: false, error: 'invalid-pet-id' };
  }
  /** 既有列表 */
  const list = await readTodoFile(key);
  /** 目标下标 */
  const index = indexOfTodo(list, id);
  if (index < 0) {
    return { ok: true };
  }
  list.splice(index, 1);
  if (!(await persist(key, list))) {
    return { ok: false, error: 'write-failed' };
  }
  return { ok: true };
};

/** 切换完成态（未找到返回 not-found） */
export const toggleTodo = async (petId: string, id: string): Promise<PetTodoResult<PetTodo>> => {
  /** 实例 id 归一化 */
  const key = petId.trim();
  if (!isValidPetId(key)) {
    return { ok: false, error: 'invalid-pet-id' };
  }
  /** 既有列表与目标下标 */
  const list = await readTodoFile(key);
  const index = indexOfTodo(list, id);
  if (index < 0) {
    return { ok: false, error: 'not-found' };
  }
  /** 切换后的条目 */
  const next: PetTodo = {
    ...list[index],
    done: !list[index].done,
    updatedAt: Date.now(),
  };
  list[index] = next;
  if (!(await persist(key, list))) {
    return { ok: false, error: 'write-failed' };
  }
  return { ok: true, todo: next };
};
