/**
 * workspaceSnapshotSeed — 启动种子结算（untitled 载体扫描、孤儿清理与回挂修复）。
 *
 * 宿主窗口注册前调用一次：清理不可解析载体、校验种子可用性、失效时回挂最新可解析载体。
 * 仅校验载体文件可解析性，不校验主根目录存在（移动盘/断连场景不误删历史）。
 */

import { app } from 'electron';
import fsSync from 'node:fs';
import path from 'node:path';
import { normRootKey } from '../../types/ide/workspaceFolders';
import { parseWorkspaceFileContent, WORKSPACE_FILE_EXT } from './workspaceFileCore';
import {
  isUntitledConfigPath,
  readWorkspaceSnapshotV2,
  resolveStartupConfigPath,
  workspaceFileIdentityOf,
  writeWorkspaceSnapshotV2,
} from './workspaceSnapshotStore';

/** untitled 组合工作区临时文件目录（与 isUntitledConfigPath 的 workspaces 目录约定同口径） */
const untitledWorkspacesDirOf = (): string => path.join(app.getPath('userData'), 'workspaces');

/** 启动种子结算结果（诊断与测试断言用） */
export type StartupSeedSettleResult = {
  /** 生效载体文件路径；null = 目录身份（无载体可挂） */
  configPath: string | null;
  /** 是否发生过种子修复（快照被写回：回挂或置空） */
  repaired: boolean;
  /** 本次清理的孤儿载体文件数 */
  removedOrphans: number;
};

/** 结算标记：每进程仅执行一次（宿主窗口注册前调用，重复调用直通） */
let startupSeedSettled = false;

/** 重置结算标记（仅测试使用） */
export function resetStartupSeedSettleForTest(): void {
  startupSeedSettled = false;
}

/** 载体文件名时间戳前缀解析（<毫秒时间戳>-<8 位十六进制>.yuna-workspace；不匹配返回 0） */
function untitledFileTimestampOf(fileName: string): number {
  const m = /^(\d+)-[0-9a-f]{8}\.yuna-workspace$/i.exec(fileName);
  return m ? Number.parseInt(m[1], 10) : 0;
}

/** 判断载体文件是否有效（存在且内容可解析为工作区文件；不校验主根目录存在） */
function isUsableCarrierFile(abs: string): boolean {
  try {
    return parseWorkspaceFileContent(fsSync.readFileSync(abs, 'utf-8'), abs).ok;
  } catch {
    return false;
  }
}

/**
 * 启动种子结算（同步；宿主窗口注册前调用一次）：
 * 1. 清理 untitled 目录中不可解析的孤儿载体（删文件 + 最近列表剔除；读取失败的文件跳过不删）；
 * 2. 种子载体有效（存在且可解析，含目录外的已保存文件）→ 直通使用；
 * 3. 种子失效 → 回挂目录内文件名时间戳最新的可解析载体（root/identity/untitled/lastConfigPath 一并修复）；
 * 4. 无可挂载体 → 失效种子置空，启动按目录身份恢复。
 * 仅校验载体文件可解析性，不校验主根目录存在（移动盘/断连场景不误删历史）。
 */
export function settleStartupUntitledSeedSync(
  opts?: { untitledDir?: string },
): StartupSeedSettleResult {
  // info 结算幂等：种子恢复只在首个宿主窗口注册前执行一次，重复调用仅回读现状
  if (startupSeedSettled) {
    return {
      configPath: resolveStartupConfigPath(readWorkspaceSnapshotV2()),
      repaired: false,
      removedOrphans: 0,
    };
  }
  startupSeedSettled = true;
  const dir = opts?.untitledDir ?? untitledWorkspacesDirOf();
  const snapshot = readWorkspaceSnapshotV2();
  let removedOrphans = 0;
  const deletedPaths: string[] = [];
  const validCarriers = new Map<string, string>();
  // 扫描 untitled 目录：可解析载体入候选，不可解析为孤儿（读取失败跳过，不当孤儿误删）
  let entries: fsSync.Dirent[] = [];
  try {
    entries = fsSync.readdirSync(dir, { withFileTypes: true });
  } catch {
    entries = [];
  }
  for (const ent of entries) {
    if (!ent.isFile() || !ent.name.toLowerCase().endsWith(WORKSPACE_FILE_EXT)) {
      continue;
    }
    const abs = path.join(dir, ent.name);
    let content: string;
    try {
      content = fsSync.readFileSync(abs, 'utf-8');
    } catch {
      continue;
    }
    const parsed = parseWorkspaceFileContent(content, abs);
    if (parsed.ok) {
      validCarriers.set(abs, parsed.mainRoot);
    } else {
      try {
        fsSync.rmSync(abs, { force: true });
        removedOrphans += 1;
        deletedPaths.push(abs);
      } catch {
        // 删除失败保留文件与最近列表条目，等待下次启动重试
      }
    }
  }
  // 孤儿清理后同步最近列表（仅剔除已成功删除的路径）
  if (deletedPaths.length > 0) {
    const deletedKeys = new Set(deletedPaths.map((p) => normRootKey(p)));
    snapshot.recents = snapshot.recents.filter((p) => !deletedKeys.has(normRootKey(p)));
  }
  // info 死条目清理：指向 untitled 目录但文件已不存在的最近列表条目剔除（保存/丢弃删文件遗留）
  let recentsDirty = deletedPaths.length > 0;
  const deadRecents = snapshot.recents.filter(
    (p) => isUntitledConfigPath(p) && !fsSync.existsSync(p),
  );
  if (deadRecents.length > 0) {
    const deadKeys = new Set(deadRecents.map((p) => normRootKey(p)));
    snapshot.recents = snapshot.recents.filter((p) => !deadKeys.has(normRootKey(p)));
    recentsDirty = true;
  }
  const candidate = resolveStartupConfigPath(snapshot);
  if (candidate && isUsableCarrierFile(candidate)) {
    // info 种子有效：孤儿/死条目清理后按需落盘最近列表，种子本身不动
    if (recentsDirty) {
      writeWorkspaceSnapshotV2(snapshot);
    }
    return { configPath: candidate, repaired: false, removedOrphans };
  }
  // 种子失效：回挂文件名时间戳最新的可解析载体（root/identity/untitled/lastConfigPath 一并修复）
  const newest = [...validCarriers.entries()].sort(
    (a, b) =>
      untitledFileTimestampOf(path.basename(b[0])) -
      untitledFileTimestampOf(path.basename(a[0])),
  )[0];
  if (newest) {
    const [abs, mainRoot] = newest;
    snapshot.root = mainRoot;
    snapshot.identity = workspaceFileIdentityOf(abs);
    snapshot.untitledConfigPath = isUntitledConfigPath(abs) ? abs : null;
    snapshot.lastConfigPath = abs;
    writeWorkspaceSnapshotV2(snapshot);
    return { configPath: abs, repaired: true, removedOrphans };
  }
  // 无载体可挂：失效种子置空（root 保留，启动按目录身份恢复）
  if (candidate) {
    const candidateKey = normRootKey(candidate);
    if (snapshot.lastConfigPath && normRootKey(snapshot.lastConfigPath) === candidateKey) {
      snapshot.lastConfigPath = null;
    }
    if (snapshot.untitledConfigPath && normRootKey(snapshot.untitledConfigPath) === candidateKey) {
      snapshot.untitledConfigPath = null;
    }
    writeWorkspaceSnapshotV2(snapshot);
    return { configPath: null, repaired: true, removedOrphans };
  }
  if (recentsDirty) {
    writeWorkspaceSnapshotV2(snapshot);
  }
  return { configPath: null, repaired: false, removedOrphans };
}
