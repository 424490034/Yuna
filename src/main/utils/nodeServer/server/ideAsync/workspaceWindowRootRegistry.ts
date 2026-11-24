/**
 * workspaceWindowRootRegistry — 窗口工作区根注册表（窗口级工作区隔离语义）。
 *
 * VS Code 式窗口单工作区模型：每个窗口（host/agent/editor）创建时即挂载自身项目根，
 * 有窗口身份但未登记按显式空工作区处理，不回落全局快照；
 * 全局快照仅作「无窗口身份」的 legacy 兜底（非窗口调用与迁移期）。
 *
 * 注册语义：
 * - registerWindowRoot(winId, null) —— 窗口已登记但无项目（blank 窗口/关闭工作区）
 * - registerWindowRoot(winId, root, configPath?) —— 挂载目录或 .yuna-workspace 文件
 * - 无窗口身份（winId 缺省）—— 回落全局快照（legacy 路径）
 */

import path from 'node:path';
import { normRootKey } from '../../types/ide/workspaceFolders';
import {
  mergeRecentPaths,
  readWorkspaceSnapshotV2,
  writeWorkspaceSnapshotV2,
} from './workspaceSnapshot';

/** 窗口根注册表条目：root=null 表示已注册但无项目；configPath 为 .yuna-workspace 文件挂载来源 */
export type WindowRootEntry = {
  /** 工作区根绝对路径（resolve 规范化）；null = 无项目 */
  root: string | null;
  /** 挂载来源的 .yuna-workspace 文件绝对路径；目录挂载为 null */
  configPath: string | null;
};

/** 窗口根注册表（yunaWinId → 条目；进程内存态，随窗口生命周期注册/注销） */
const windowRootsByYunaWinId = new Map<string, WindowRootEntry>();

/** 平台窗口 id 集合（主窗口/终端集成窗口只借用身份解析，不参与业主查询） */
const platformWinIds = new Set<string>();

/** 标记平台窗口（登记 yuna 身份时调用） */
export function markPlatformWindow(yunaWinId: string): void {
  platformWinIds.add(yunaWinId);
}

/** 取消平台窗口标记（窗口关闭时调用） */
export function unmarkPlatformWindow(yunaWinId: string): void {
  platformWinIds.delete(yunaWinId);
}

/** 是否为平台窗口（不参与业主查询） */
export function isPlatformWindow(yunaWinId: string): boolean {
  return platformWinIds.has(yunaWinId);
}

/** 注册窗口工作区根（窗口创建/挂载/关闭工作区时调用；仅内存态，不触碰全局快照） */
export function registerWindowRoot(
  yunaWinId: string,
  root: string | null,
  configPath?: string | null,
): void {
  windowRootsByYunaWinId.set(yunaWinId, {
    root: root ? path.resolve(root) : null,
    configPath: configPath ?? null,
  });
}

/** 建会根登记判定结果：registered=已登记生效；idempotent=同根幂等跳过；rejected=异根拒绝 */
export type RegisterWindowRootIfVacantResult = 'registered' | 'idempotent' | 'rejected';

/**
 * 建会根登记护栏（终端 cwd 建会通道专用）：
 * 仅窗口条目为空根（root 与 configPath 均空，含未登记）时登记；
 * 已挂目录且同根幂等跳过（保留 configPath 注册形态）；异根一律拒绝。
 * 防终端 cwd 覆盖窗口已注册的载体身份——否则会话绑错身份键，重启后该载体下历史不可见。
 */
export function registerWindowRootIfVacant(
  yunaWinId: string,
  root: string,
): RegisterWindowRootIfVacantResult {
  const entry = windowRootsByYunaWinId.get(yunaWinId);
  const targetNorm = normRootKey(path.resolve(root));
  if (!entry || (!entry.root && !entry.configPath)) {
    registerWindowRoot(yunaWinId, root);
    return 'registered';
  }
  // info 同根幂等：不重写条目（防 configPath 被目录形态覆盖），身份键维持载体文件语义
  if (entry.root && normRootKey(entry.root) === targetNorm) {
    return 'idempotent';
  }
  return 'rejected';
}

/** 注销窗口工作区根（窗口销毁时调用；注销后该窗口按无根窗口处理） */
export function unregisterWindowRoot(yunaWinId: string): void {
  windowRootsByYunaWinId.delete(yunaWinId);
}

/** 读取窗口已注册条目；未注册返回 undefined（与显式 null 区分） */
export function readWindowRootEntry(yunaWinId: string): WindowRootEntry | undefined {
  return windowRootsByYunaWinId.get(yunaWinId);
}

/** 列出所有已登记窗口根（仅含非空 root；用于已登记工作区枚举） */
export function listRegisteredWindowRoots(): Array<{ yunaWinId: string; root: string }> {
  const result: Array<{ yunaWinId: string; root: string }> = [];
  for (const [yunaWinId, entry] of windowRootsByYunaWinId) {
    if (entry.root) {
      result.push({ yunaWinId, root: entry.root });
    }
  }
  return result;
}

/** 列出注册表全部条目（供解析/查询模块遍历；引用直接暴露内部条目，勿改写） */
export function listWindowRootEntries(): Array<[string, WindowRootEntry]> {
  return [...windowRootsByYunaWinId.entries()];
}

/** 读取窗口已注册根；未注册返回 undefined */
export function readWindowRoot(yunaWinId: string): string | null | undefined {
  return windowRootsByYunaWinId.get(yunaWinId)?.root;
}

/**
 * 读取窗口工作区种子（供新窗口继承调用方当前工作区）：
 * 组合工作区文件（configPath）优先——继承后能同时恢复主项目与参考项目；其次目录根；
 * 无工作区（未登记 / 空根）返回 null，由调用方按空态处理。
 */
export function readInheritedWorkspaceSeed(
  yunaWinId?: string,
): { projectPath: string } | null {
  if (!yunaWinId) {
    return null;
  }
  const entry = windowRootsByYunaWinId.get(yunaWinId);
  const projectPath = entry?.configPath ?? entry?.root ?? null;
  return projectPath ? { projectPath } : null;
}

/** 最近列表去重置顶（按归一键去重；仅动 recents，不影响 root/identity 等其他字段） */
export function recordRecentPath(absPath: string): void {
  const resolved = path.resolve(absPath);
  // info 窗口级合并：新项置顶 + 保留其他窗口已写入的最近项（不整表覆盖）
  const snapshot = readWorkspaceSnapshotV2();
  snapshot.recents = mergeRecentPaths(snapshot.recents, [resolved]);
  writeWorkspaceSnapshotV2(snapshot);
}

/** 清空注册表（仅测试使用；生产窗口生命周期由窗口工厂维护） */
export function clearWindowRootsForTest(): void {
  windowRootsByYunaWinId.clear();
  platformWinIds.clear();
}
