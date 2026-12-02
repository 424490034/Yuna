/**
 * petTodosRpc — 桌宠待办 CRUD RPC（POST `/ai/petDesktop/todos`）。
 *
 * 动作：`todos:list` / `todos:create` / `todos:update` / `todos:delete` / `todos:toggle`。
 * 待办本体由 petTodos 落盘（userData/pet-todos/<petId>.json，原子写），
 * 本 handler 只做入参归一化、动作分发与错误码透传。
 */
import type { LogicFuncProps } from '../../../router';
import {
  createTodo,
  deleteTodo,
  listTodos,
  toggleTodo,
  updateTodo,
} from '../../../../petDesktop/petTodos';

/** 请求体形状 */
interface PetTodosBody {
  /** 动作名 */
  action?: string;
  /** 实例 id */
  petId?: string;
  /** 待办 id（update/delete/toggle） */
  id?: string;
  /** 标题（create/update） */
  title?: string;
  /** 到期时间戳（create/update；null 清除） */
  dueAt?: number | null;
  /** 完成态（update） */
  done?: boolean;
  /** 已触发提醒档位（update；提醒去重记录） */
  markFiredTier?: string;
}

type PetTodosRpcProps = LogicFuncProps<unknown, PetTodosBody>;

/** 收窄非空字符串（去首尾空白） */
const asText = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/** 桌宠待办 RPC 入口 */
export default async (requestData: PetTodosRpcProps) => {
  const body = requestData.requestBody?.body ?? {};
  /** 动作名 */
  const action = asText(body.action);
  /** 目标实例 id */
  const petId = asText(body.petId);
  if (!petId) {
    return { ok: false, error: 'invalid-pet-id' };
  }
  switch (action) {
    case 'todos:list':
      return { ok: true, todos: await listTodos(petId) };
    case 'todos:create': {
      /** 新增结果 */
      const created = await createTodo(petId, { title: body.title, dueAt: body.dueAt });
      return created.ok
        ? { ok: true, todo: created.todo }
        : { ok: false, error: created.error };
    }
    case 'todos:update': {
      /** 目标待办 id */
      const id = asText(body.id);
      if (!id) {
        return { ok: false, error: 'invalid-id' };
      }
      /** 更新结果 */
      const updated = await updateTodo(petId, id, {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.dueAt !== undefined ? { dueAt: body.dueAt } : {}),
        ...(body.done !== undefined ? { done: body.done } : {}),
        ...(body.markFiredTier !== undefined ? { markFiredTier: body.markFiredTier } : {}),
      });
      return updated.ok
        ? { ok: true, todo: updated.todo }
        : { ok: false, error: updated.error };
    }
    case 'todos:delete': {
      /** 目标待办 id */
      const id = asText(body.id);
      if (!id) {
        return { ok: false, error: 'invalid-id' };
      }
      /** 删除结果（幂等成功） */
      const removed = await deleteTodo(petId, id);
      return removed.ok ? { ok: true } : { ok: false, error: removed.error };
    }
    case 'todos:toggle': {
      /** 目标待办 id */
      const id = asText(body.id);
      if (!id) {
        return { ok: false, error: 'invalid-id' };
      }
      /** 切换结果 */
      const toggled = await toggleTodo(petId, id);
      return toggled.ok
        ? { ok: true, todo: toggled.todo }
        : { ok: false, error: toggled.error };
    }
    default:
      return { ok: false, error: 'invalid-action' };
  }
};
