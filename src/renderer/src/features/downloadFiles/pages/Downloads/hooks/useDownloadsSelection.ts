import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type React from 'react';
import type { DownloadTaskView } from '../types';

/** 选择状态选项 */
export interface UseDownloadsSelectionOptions {
  /** 焦点任务消失后回调新的焦点任务 */
  onFocusedTaskLost?: (nextId: string | null) => void;
}

/**
 * 下载列表选择状态
 * 支持单选、Ctrl 多选、Shift 区间选择与全选
 * @param tasks 当前可见任务
 * @param options 选择状态选项
 * @returns 选择状态与操作
 */
export const useDownloadsSelection = (
  tasks: DownloadTaskView[],
  options: UseDownloadsSelectionOptions = {},
) => {
  // 已选任务
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  // 当前焦点任务
  const [focusedId, setFocusedId] = useState<string | null>(null);
  // 区间锚点
  const [anchorId, setAnchorId] = useState<string | null>(null);
  // 当前焦点引用
  const focusedIdRef = useRef<string | null>(focusedId);
  // 上一次可见任务顺序
  const previousTasksRef = useRef<DownloadTaskView[]>(tasks);
  // 焦点丢失回调引用
  const onFocusedTaskLostRef = useRef(options.onFocusedTaskLost);
  focusedIdRef.current = focusedId;
  onFocusedTaskLostRef.current = options.onFocusedTaskLost;

  // 可见任务变化后清理不可见选中项与失效锚点，焦点任务消失时移动到相邻行
  useEffect(() => {
    // 变化前的可见任务
    const previousTasks = previousTasksRef.current;
    previousTasksRef.current = tasks;
    const visibleIds = new Set(tasks.map((task) => task.id));
    setSelectedIds((prev) => {
      const next = prev.filter((id) => visibleIds.has(id));
      return next.length === prev.length ? prev : next;
    });
    setAnchorId((prev) => (prev && visibleIds.has(prev) ? prev : null));
    const currentFocused = focusedIdRef.current;
    if (currentFocused && !visibleIds.has(currentFocused)) {
      const previousIndex = previousTasks.findIndex(
        (task) => task.id === currentFocused,
      );
      const nextIndex = Math.min(
        previousIndex >= 0 ? previousIndex : 0,
        Math.max(0, tasks.length - 1),
      );
      const nextTask = tasks[nextIndex] ?? null;
      const nextId = nextTask ? nextTask.id : null;
      setFocusedId(nextId);
      focusedIdRef.current = nextId;
      onFocusedTaskLostRef.current?.(nextId);
      return;
    }
    setFocusedId((prev) => (prev && visibleIds.has(prev) ? prev : null));
  }, [tasks]);

  // 有效选中项
  const selected = useMemo(
    () => tasks.filter((task) => selectedIds.includes(task.id)),
    [tasks, selectedIds],
  );

  // 处理行点击
  const handleRowSelect = useCallback(
    (task: DownloadTaskView, event: React.MouseEvent) => {
      const additive = event.ctrlKey || event.metaKey;
      const range = event.shiftKey;

      if (range && anchorId) {
        const anchorIndex = tasks.findIndex((item) => item.id === anchorId);
        const currentIndex = tasks.findIndex((item) => item.id === task.id);
        if (anchorIndex >= 0 && currentIndex >= 0) {
          const [start, end] =
            anchorIndex < currentIndex
              ? [anchorIndex, currentIndex]
              : [currentIndex, anchorIndex];
          setSelectedIds(tasks.slice(start, end + 1).map((item) => item.id));
          setFocusedId(task.id);
          return;
        }
      }

      if (additive) {
        setSelectedIds((prev) =>
          prev.includes(task.id)
            ? prev.filter((id) => id !== task.id)
            : [...prev, task.id],
        );
        setFocusedId(task.id);
        setAnchorId(task.id);
        return;
      }

      setSelectedIds([task.id]);
      setFocusedId(task.id);
      setAnchorId(task.id);
    },
    [anchorId, tasks],
  );

  // 复选框切换
  const toggleTask = useCallback((taskId: string) => {
    setSelectedIds((prev) =>
      prev.includes(taskId)
        ? prev.filter((id) => id !== taskId)
        : [...prev, taskId],
    );
    setFocusedId(taskId);
    setAnchorId(taskId);
  }, []);

  // 全选
  const selectAll = useCallback(() => {
    setSelectedIds(tasks.map((task) => task.id));
  }, [tasks]);

  // 清空选择
  const clearSelection = useCallback(() => {
    setSelectedIds([]);
    setFocusedId(null);
    setAnchorId(null);
  }, []);

  // 全选状态
  const allSelected = tasks.length > 0 && selectedIds.length === tasks.length;
  // 部分选中
  const partiallySelected =
    selectedIds.length > 0 && selectedIds.length < tasks.length;

  return {
    selectedIds,
    selected,
    focusedId,
    allSelected,
    partiallySelected,
    handleRowSelect,
    toggleTask,
    selectAll,
    clearSelection,
    setSelectedIds,
    setFocusedId,
  };
};
