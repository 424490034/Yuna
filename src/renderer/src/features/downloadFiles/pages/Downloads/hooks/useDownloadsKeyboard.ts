import { useEffect } from 'react';
import type { DownloadTaskView } from '../types';
import { useCommandBindings } from '../../../commands/bindings';
import { matchesAccelerator } from '../../../../../../../shared/download/accelerators';

/** 键盘操作参数 */
export interface UseDownloadsKeyboardOptions {
  /** 当前可见任务 */
  tasks: DownloadTaskView[];
  /** 焦点任务 */
  focusedId: string | null;
  /** 是否处于下载页 */
  active?: boolean;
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
  /** 暂停任务 */
  onPauseTask?: (task: DownloadTaskView) => void;
  /** 恢复任务 */
  onResumeTask?: (task: DownloadTaskView) => void;
  /** 重试任务 */
  onRetryTask?: (task: DownloadTaskView) => void;
  /** 重新做种 */
  onReseedTask?: (task: DownloadTaskView) => void;
  /** 停止做种 */
  onStopSeedingTask?: (task: DownloadTaskView) => void;
  /** 打开任务目录 */
  onOpenFolderTask?: (task: DownloadTaskView) => void;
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
 * 支持全选、检查器、新建、设置、方向键、任务操作与删除
 * @param options 键盘操作参数
 */
export const useDownloadsKeyboard = ({
  tasks,
  focusedId,
  active = true,
  onSelectAll,
  onSelect,
  onFocus,
  onToggleInspector,
  onOpenAddTask,
  onOpenSettings,
  onRequestRemove,
  onRequestRemoveFiles,
  onCopyLink,
  onPauseTask,
  onResumeTask,
  onRetryTask,
  onReseedTask,
  onStopSeedingTask,
  onOpenFolderTask,
}: UseDownloadsKeyboardOptions) => {
  const bindings = useCommandBindings();

  useEffect(() => {
    if (!active) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target)) {
        return;
      }

      const effective = bindings.effective;
      if (matchesAccelerator(event, effective['app.select-all'])) {
        event.preventDefault();
        onSelectAll();
        return;
      }
      if (matchesAccelerator(event, effective['app.toggle-inspector'])) {
        event.preventDefault();
        onToggleInspector();
        return;
      }
      if (matchesAccelerator(event, effective['app.new-task'])) {
        event.preventDefault();
        onOpenAddTask();
        return;
      }
      if (matchesAccelerator(event, effective['app.settings'])) {
        event.preventDefault();
        onOpenSettings();
        return;
      }

      // 焦点任务不存在时仅支持方向键定位首个任务
      const currentIndex = tasks.findIndex(
        (task) =>
          task.id === focusedId ||
          task.children?.some((child) => child.id === focusedId),
      );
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
      const focusedEntry = tasks.find(
        (task) =>
          task.id === focusedId ||
          task.children?.some((child) => child.id === focusedId),
      );
      const focusedTask =
        focusedEntry?.isGroup && focusedEntry.id !== focusedId
          ? focusedEntry.children?.find((child) => child.id === focusedId)
          : focusedEntry;
      if (!focusedTask) {
        return;
      }

      // 任务操作快捷键仅在状态匹配时触发
      if (
        matchesAccelerator(event, effective['task.pause']) &&
        focusedTask.status === 'active'
      ) {
        event.preventDefault();
        onPauseTask?.(focusedTask);
        return;
      }
      if (
        matchesAccelerator(event, effective['task.resume']) &&
        (focusedTask.status === 'paused' || focusedTask.status === 'waiting')
      ) {
        event.preventDefault();
        onResumeTask?.(focusedTask);
        return;
      }
      if (
        matchesAccelerator(event, effective['task.retry']) &&
        focusedTask.status === 'error'
      ) {
        event.preventDefault();
        onRetryTask?.(focusedTask);
        return;
      }
      if (
        matchesAccelerator(event, effective['task.reseed']) &&
        focusedTask.status === 'complete' &&
        focusedTask.isBitTorrent
      ) {
        event.preventDefault();
        onReseedTask?.(focusedTask);
        return;
      }
      if (
        matchesAccelerator(event, effective['task.stop-seeding']) &&
        focusedTask.isSeeding
      ) {
        event.preventDefault();
        onStopSeedingTask?.(focusedTask);
        return;
      }
      if (matchesAccelerator(event, effective['task.open-folder'])) {
        event.preventDefault();
        onOpenFolderTask?.(focusedTask);
        return;
      }
      if (matchesAccelerator(event, effective['task.remove'])) {
        event.preventDefault();
        if (isDialogOpen()) {
          return;
        }
        onRequestRemove(focusedTask);
        return;
      }
      if (matchesAccelerator(event, effective['task.remove-files'])) {
        event.preventDefault();
        if (isDialogOpen()) {
          return;
        }
        onRequestRemoveFiles(focusedTask);
        return;
      }
      if (matchesAccelerator(event, effective['task.copy-link'])) {
        event.preventDefault();
        onCopyLink(focusedTask);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [
    active,
    bindings,
    focusedId,
    onCopyLink,
    onFocus,
    onOpenAddTask,
    onOpenFolderTask,
    onOpenSettings,
    onPauseTask,
    onRequestRemove,
    onRequestRemoveFiles,
    onReseedTask,
    onResumeTask,
    onRetryTask,
    onSelect,
    onSelectAll,
    onStopSeedingTask,
    onToggleInspector,
    tasks,
  ]);
};
