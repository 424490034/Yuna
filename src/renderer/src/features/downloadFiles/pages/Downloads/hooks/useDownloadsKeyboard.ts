import { useEffect } from 'react';
import type { DownloadTaskView } from '../types';

/** 键盘操作参数 */
export interface UseDownloadsKeyboardOptions {
  /** 当前可见任务 */
  tasks: DownloadTaskView[];
  /** 焦点任务 */
  focusedId: string | null;
  /** 全选 */
  onSelectAll: () => void;
  /** 选中任务 */
  onSelect: (taskId: string) => void;
  /** 聚焦任务 */
  onFocus: (taskId: string) => void;
  /** 切换检查器 */
  onToggleInspector: () => void;
  /** 新建任务 */
  onOpenAddTask: () => void;
  /** 打开设置 */
  onOpenSettings: () => void;
  /** 删除任务记录 */
  onRequestRemove: (task: DownloadTaskView) => void;
  /** 删除任务与文件 */
  onRequestRemoveFiles: (task: DownloadTaskView) => void;
  /** 复制链接 */
  onCopyLink: (task: DownloadTaskView) => void;
}

/**
 * 判断事件目标是否处于输入场景
 * @param target 事件目标
 * @returns 是否处于输入场景
 */
const isEditableTarget = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  Boolean(target.closest('input, textarea, select, [contenteditable="true"]'));

/**
 * 判断是否有对话框打开
 * @returns 是否打开对话框
 */
const isDialogOpen = (): boolean =>
  Boolean(document.querySelector('[role="dialog"], [role="alertdialog"]'));

/**
 * 下载列表键盘操作
 * 支持全选、检查器、新建、设置、方向键、删除与 Shift+Delete
 * @param options 键盘操作参数
 */
export const useDownloadsKeyboard = ({
  tasks,
  focusedId,
  onSelectAll,
  onSelect,
  onFocus,
  onToggleInspector,
  onOpenAddTask,
  onOpenSettings,
  onRequestRemove,
  onRequestRemoveFiles,
  onCopyLink,
}: UseDownloadsKeyboardOptions) => {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target)) {
        return;
      }

      const modifier = event.ctrlKey || event.metaKey;
      if (modifier && event.key.toLowerCase() === 'a') {
        event.preventDefault();
        onSelectAll();
        return;
      }
      if (modifier && event.key.toLowerCase() === 'i') {
        event.preventDefault();
        onToggleInspector();
        return;
      }
      if (modifier && event.key.toLowerCase() === 'n') {
        event.preventDefault();
        onOpenAddTask();
        return;
      }
      if (modifier && event.key === ',') {
        event.preventDefault();
        onOpenSettings();
        return;
      }

      // 焦点任务不存在时仅支持方向键定位首个任务
      const currentIndex = tasks.findIndex((task) => task.id === focusedId);
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        if (tasks.length === 0) {
          return;
        }
        const delta = event.key === 'ArrowDown' ? 1 : -1;
        const nextIndex =
          currentIndex < 0
            ? 0
            : Math.min(tasks.length - 1, Math.max(0, currentIndex + delta));
        const nextTask = tasks[nextIndex];
        onSelect(nextTask.id);
        onFocus(nextTask.id);
        return;
      }

      if (!focusedId) {
        return;
      }
      const focusedTask = tasks.find((task) => task.id === focusedId);
      if (!focusedTask) {
        return;
      }
      if (event.key === 'Delete' && !event.altKey) {
        event.preventDefault();
        if (isDialogOpen()) {
          return;
        }
        if (event.shiftKey) {
          onRequestRemoveFiles(focusedTask);
        } else {
          onRequestRemove(focusedTask);
        }
        return;
      }
      if (modifier && event.key.toLowerCase() === 'c') {
        event.preventDefault();
        onCopyLink(focusedTask);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [
    focusedId,
    onCopyLink,
    onFocus,
    onOpenAddTask,
    onOpenSettings,
    onRequestRemove,
    onRequestRemoveFiles,
    onSelect,
    onSelectAll,
    onToggleInspector,
    tasks,
  ]);
};
