/**
 * useEditorDragOutWindow — 拖出编辑器到新窗口的渲染层接线（释放点判定 + IPC 开窗 + move/copy 语义）。
 *
 * 官方语义：
 * - 释放点判定（dragOutWindow.isDragOutToNewWindow）：光标未出窗口不开窗（防误触）；
 * - move：旧窗关闭该文档；copy：旧窗保留；
 * - 模型所有权：文档模型不跨窗共享，move 转移所有权（viewState 随迁），copy 新窗重开。
 */

import { useCallback } from 'react';
import {
  isDragOutToNewWindow,
  resolveDragOutBounds,
  type DragDisplayBounds,
} from '../utils/dragOutWindow';

/** 平台 Electron IPC 渲染端最小接口（与 preload 暴露一致） */
interface PlatformIpcLike {
  invokeMessage(channel: string, args?: unknown[]): Promise<unknown>;
}

/** 拖出窗口 IPC 通道（与主进程 editorWindow.ts 常量同值） */
const IDE_EDITOR_WINDOW_CREATE_CHANNEL = 'ide-editor-window-create';

/** 读取平台 IPC（非 Electron 环境返回 null，拖出能力降级禁用） */
function getPlatformIpc(): PlatformIpcLike | null {
  if (typeof window === 'undefined') {
    return null;
  }
  return (
    (window as unknown as { electron?: { ipcRenderer?: PlatformIpcLike } }).electron?.ipcRenderer ?? null
  );
}

/** 拖出开窗入参 */
export interface DragOutOpenParams {
  /** 释放点屏幕坐标 */
  screenX: number;
  /** 释放点屏幕坐标 */
  screenY: number;
  /** 拖拽影像元素尺寸（偏移计算用） */
  dragImage: { width: number; height: number };
  /** 待打开文档（工作区相对路径列表） */
  relPaths: string[];
  /** move 语义（旧窗关闭文档）；false 为 copy */
  move: boolean;
  /** 工作区根路径 */
  workspaceRoot: string | null;
  /** 显示器边界（钳制新窗位置；缺省不钳制） */
  display?: DragDisplayBounds;
  /** 跳过「窗口内释放」判定（右键菜单开窗无拖拽释放点；拖拽路径不得设置） */
  force?: boolean;
}

/** 拖出判定 + 开窗结果 */
export interface DragOutResult {
  /** 是否已请求开窗 */
  opened: boolean;
  /** 未开窗原因（窗口内释放防误触 / IPC 不可用） */
  reason?: 'insideWindow' | 'ipcUnavailable';
}

/** 拖出窗口接线 hook（返回 judge+open 一体入口） */
export function useEditorDragOutWindow() {
  /** 判定释放点并请求开新窗（返回判定结果供调用方执行 move/copy 后续） */
  const openEditorInNewWindow = useCallback(async (params: DragOutOpenParams): Promise<DragOutResult> => {
    // 官方防误触：光标未出窗口不开窗（聚焦窗口内释放）；菜单开窗显式跳过该判定
    if (!params.force) {
      const out = isDragOutToNewWindow(
        { x: params.screenX, y: params.screenY },
        {
          x: window.screenX,
          y: window.screenY,
          width: window.outerWidth,
          height: window.outerHeight,
        },
        { windowFocused: document.hasFocus() },
      );
      if (!out) {
        return { opened: false, reason: 'insideWindow' };
      }
    }
    const ipc = getPlatformIpc();
    if (!ipc) {
      return { opened: false, reason: 'ipcUnavailable' };
    }
    // 新窗位置：释放点 - 拖拽影像偏移（钳显示器边界）
    const bounds = resolveDragOutBounds(
      { x: params.screenX, y: params.screenY },
      params.dragImage,
      params.display,
    );
    await ipc.invokeMessage(IDE_EDITOR_WINDOW_CREATE_CHANNEL, [
      {
        x: bounds.x,
        y: bounds.y,
        move: params.move,
        relPaths: params.relPaths,
        workspaceRoot: params.workspaceRoot ?? undefined,
      },
    ]);
    return { opened: true };
  }, []);

  return { openEditorInNewWindow };
}
