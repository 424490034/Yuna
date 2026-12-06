import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type React from 'react';
import type { DownloadTaskView } from '../types';

/** 选择状态选项 */
export interface UseDownloadsSelectionOptions {
  /** 顶层可见行，批次父行会展开为子任务选择 */
  entries?: DownloadTaskView[];
  /** 可选择的子任务与普通任务标识 */
  selectableIds?: string[];
  /** 焦点任务消失后回调新的焦点任务 */
  onFocusedTaskLost?: (nextId: string | null) => void;
}

/**
 * 读取顶层行包含的任务标识
 * @param entry 顶层行
 * @returns 任务标识列表
 */
const entryTaskIds = (entry: DownloadTaskView): string[] =>
  entry.isGroup
    ? (entry.children ?? []).map((child) => child.id)
    : [entry.id];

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
  // 顶层可见行
  const entries = options.entries ?? tasks;
  // 可选择的任务标识
  const selectableIds = useMemo(
    () => options.selectableIds ?? tasks.map((task) => task.id),
    [options.selectableIds, tasks],
  );
  // 当前焦点引用
  const focusedIdRef = useRef<string | null>(focusedId);
  // 上一次可见行顺序
  const previousEntriesRef = useRef<DownloadTaskView[]>(entries);
  // 焦点丢失回调引用
  const onFocusedTaskLostRef = useRef(options.onFocusedTaskLost);
  focusedIdRef.current = focusedId;
  onFocusedTaskLostRef.current = options.onFocusedTaskLost;

  // 可见任务变化后清理不可见选中项与失效锚点，焦点任务消失时移动到相邻行
  useEffect(() => {
    // 变化前的可见行
    const previousEntries = previousEntriesRef.current;
    previousEntriesRef.current = entries;
    const selectableSet = new Set(selectableIds);
    const focusVisibleIds = new Set([
      ...selectableIds,
      ...entries.map((entry) => entry.id),
    ]);
    setSelectedIds((prev) => {
      const next = prev.filter((id) => selectableSet.has(id));
      return next.length === prev.length ? prev : next;
    });
    setAnchorId((prev) => (prev && focusVisibleIds.has(prev) ? prev : null));
    const currentFocused = focusedIdRef.current;
    if (currentFocused && !focusVisibleIds.has(currentFocused)) {
      const previousIndex = previousEntries.findIndex(
        (entry) =>
          entry.id === currentFocused ||
          entry.children?.some((child) => child.id === currentFocused),
      );
      const nextIndex = Math.min(
        previousIndex >= 0 ? previousIndex : 0,
        Math.max(0, entries.length - 1),
      );
      const nextEntry = entries[nextIndex] ?? null;
      const nextId = nextEntry ? nextEntry.id : null;
      setFocusedId(nextId);
      focusedIdRef.current = nextId;
      onFocusedTaskLostRef.current?.(nextId);
      return;
    }
    setFocusedId((prev) => (prev && focusVisibleIds.has(prev) ? prev : null));
  }, [entries, selectableIds]);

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
      const currentEntryIndex = entries.findIndex(
        (entry) =>
          entry.id === task.id ||
          entry.children?.some((child) => child.id === task.id),
      );

      if (range && anchorId) {
        const anchorIndex = entries.findIndex(
          (entry) =>
            entry.id === anchorId ||
            entry.children?.some((child) => child.id === anchorId),
        );
        if (anchorIndex >= 0 && currentEntryIndex >= 0) {
          const [start, end] =
            anchorIndex < currentEntryIndex
              ? [anchorIndex, currentEntryIndex]
              : [currentEntryIndex, anchorIndex];
          setSelectedIds(entries.slice(start, end + 1).flatMap(entryTaskIds));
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
        setAnchorId(
          currentEntryIndex >= 0 ? entries[currentEntryIndex].id : task.id,
        );
        return;
      }

      setSelectedIds([task.id]);
      setFocusedId(task.id);
      setAnchorId(
        currentEntryIndex >= 0 ? entries[currentEntryIndex].id : task.id,
      );
    },
    [anchorId, entries],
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

  // 切换批次全部子任务
  const toggleGroup = useCallback(
    (group: DownloadTaskView) => {
      const ids = entryTaskIds(group);
      const allSelected =
        ids.length > 0 && ids.every((id) => selectedIds.includes(id));
      setSelectedIds((prev) =>
        allSelected
          ? prev.filter((id) => !ids.includes(id))
          : [...new Set([...prev, ...ids])],
      );
      setFocusedId(group.id);
      setAnchorId(group.id);
    },
    [selectedIds],
  );

  // 全选
  const selectAll = useCallback(() => {
    setSelectedIds(selectableIds);
  }, [selectableIds]);

  // 清空选择
  const clearSelection = useCallback(() => {
    setSelectedIds([]);
    setFocusedId(null);
    setAnchorId(null);
  }, []);

  // 全选状态
  const allSelected =
    selectableIds.length > 0 &&
    selectableIds.every((id) => selectedIds.includes(id));
  // 部分选中
  const partiallySelected =
    selectedIds.some((id) => selectableIds.includes(id)) && !allSelected;

  return {
    selectedIds,
    selected,
    focusedId,
    allSelected,
    partiallySelected,
    handleRowSelect,
    toggleTask,
    toggleGroup,
    selectAll,
    clearSelection,
    setSelectedIds,
    setFocusedId,
  };
};
