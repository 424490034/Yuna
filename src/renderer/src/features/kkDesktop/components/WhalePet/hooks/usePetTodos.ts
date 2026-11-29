/**
 * usePetTodos — 待办面板数据控制器（列表轮询 + 新增 / 勾选 / 改期 / 删除）。
 *
 * 所有变更走主进程 RPC 落盘后回读列表，面板只做展示与交互；
 * 过期拦截在控制器内判定（到期时间早于当前时刻拒绝提交）。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePetTodosRpc } from '../../../../../apis/ai/petDesktop';
import type { PetTodo, PetTodosBody } from '../../../../../apis/ai/petDesktop';

/** 列表轮询间隔（毫秒；面板打开期间静默刷新） */
const LIST_POLL_MS = 5000;

/** 待办面板数据控制器 */
export interface PetTodosController {
  /** 排序后的待办列表 */
  todos: PetTodo[];
  /** 列表加载中 */
  loading: boolean;
  /** 列表错误 */
  error: string | null;
  /** 最近一次操作错误（新增/勾选/删除失败） */
  actionError: string | null;
  /** 手动刷新 */
  refresh: (showLoading?: boolean) => Promise<void>;
  /** 新增待办（dueAt 为空表示无期限） */
  create: (input: { title: string; dueAt?: number | null }) => Promise<boolean>;
  /** 切换完成态 */
  toggle: (id: string) => Promise<void>;
  /** 修改到期时间（null 清除） */
  updateDue: (id: string, dueAt: number | null) => Promise<void>;
  /** 删除待办（幂等） */
  remove: (id: string) => Promise<void>;
  /** 清除操作错误 */
  clearActionError: () => void;
}

/** 待办面板数据控制器（打开期间轮询，全部变更后回读） */
export const usePetTodos = (petId: string, open: boolean): PetTodosController => {
  /** 待办 RPC */
  const [, fetchTodos] = usePetTodosRpc();
  /** 待办列表 */
  const [todos, setTodos] = useState<PetTodo[]>([]);
  /** 列表加载中 */
  const [loading, setLoading] = useState(false);
  /** 列表错误 */
  const [error, setError] = useState<string | null>(null);
  /** 操作错误 */
  const [actionError, setActionError] = useState<string | null>(null);
  /** 请求序号（丢弃过期响应） */
  const seqRef = useRef(0);
  /** 变更提交中标记（防重复提交） */
  const busyRef = useRef(false);

  /** 拉取列表（showLoading=false 用于轮询静默刷新） */
  const refresh = useCallback(
    async (showLoading = true): Promise<void> => {
      const seq = ++seqRef.current;
      if (showLoading) {
        setLoading(true);
      }
      try {
        const response = await fetchTodos({ data: { action: 'todos:list', petId } });
        const payload = response?.data;
        if (seq !== seqRef.current) {
          return;
        }
        if (!payload?.ok) {
          setError(payload?.error ?? '待办加载失败');
          return;
        }
        setTodos(payload.todos ?? []);
        setError(null);
      } catch {
        if (seq === seqRef.current) {
          setError('待办加载失败');
        }
      } finally {
        if (showLoading) {
          setLoading(false);
        }
      }
    },
    [fetchTodos, petId],
  );

  /** 统一提交入口（防重复 + 错误归一 + 成功后回读） */
  const submit = useCallback(
    async (body: Omit<PetTodosBody, 'petId'>): Promise<boolean> => {
      if (busyRef.current) {
        return false;
      }
      busyRef.current = true;
      setActionError(null);
      try {
        const response = await fetchTodos({ data: { ...body, petId } });
        const payload = response?.data;
        if (!payload?.ok) {
          setActionError(payload?.error ?? '操作失败');
          return false;
        }
        await refresh(false);
        return true;
      } catch {
        setActionError('操作失败');
        return false;
      } finally {
        busyRef.current = false;
      }
    },
    [fetchTodos, petId, refresh],
  );

  /** 新增待办 */
  const create = useCallback(
    (input: { title: string; dueAt?: number | null }): Promise<boolean> =>
      submit({ action: 'todos:create', title: input.title, dueAt: input.dueAt ?? null }),
    [submit],
  );

  /** 切换完成态 */
  const toggle = useCallback(
    async (id: string): Promise<void> => {
      await submit({ action: 'todos:toggle', id });
    },
    [submit],
  );

  /** 修改到期时间 */
  const updateDue = useCallback(
    async (id: string, dueAt: number | null): Promise<void> => {
      await submit({ action: 'todos:update', id, dueAt });
    },
    [submit],
  );

  /** 删除待办 */
  const remove = useCallback(
    async (id: string): Promise<void> => {
      await submit({ action: 'todos:delete', id });
    },
    [submit],
  );

  /** 清除操作错误 */
  const clearActionError = useCallback(() => {
    setActionError(null);
  }, []);

  /** 打开期间轮询列表（到期逾期状态实时感知） */
  useEffect(() => {
    if (!open) {
      return;
    }
    void refresh(true);
    const timer = window.setInterval(() => {
      void refresh(false);
    }, LIST_POLL_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [open, refresh]);

  /** 卸载时作废在途响应 */
  useEffect(
    () => () => {
      seqRef.current += 1;
    },
    [],
  );

  return useMemo(
    () => ({
      todos,
      loading,
      error,
      actionError,
      refresh,
      create,
      toggle,
      updateDue,
      remove,
      clearActionError,
    }),
    [todos, loading, error, actionError, refresh, create, toggle, updateDue, remove, clearActionError],
  );
};
