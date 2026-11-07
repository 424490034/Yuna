/**
 * channelTargetWindow — 编排目标工作区窗口身份解析
 *
 * 优先复用已打开工作区窗口；未打开时登记渠道 worker 身份，
 * 让线程创建、列表与派发都按目标工作区身份执行。
 */

import { normRootKey } from '../../../types/ide/workspaceFolders';
import {
  findWindowRootByPath,
  registerWindowRoot,
} from '../../ideAsync/workspaceWindowRoots';

/** 生成目标工作区 worker 窗口 id */
export function buildChannelTargetWindowId(workspaceRoot: string): string {
  return `channel-worker:${normRootKey(workspaceRoot)}`;
}

/** 解析目标工作区窗口 id */
export function resolveChannelTargetWindow(workspaceRoot: string): string {
  const existing = findWindowRootByPath(workspaceRoot);
  if (existing) {
    return existing;
  }
  const winId = buildChannelTargetWindowId(workspaceRoot);
  registerWindowRoot(winId, workspaceRoot);
  return winId;
}
