/**
 * workspaceRefsFile — 工作区仓库内参考项目清单文件（.yuna/references.json）。
 *
 * 解决 refs 按实例 userData 隔离导致的跨实例失联：生产/开发/调试实例打开同一工作区
 * 时各自维护独立的 electron-store 记忆，参考项目清单互不可见（表现为部分实例读不到参考项目）。
 * 清单落仓库内文件后随工作区走：文件存在时以文件为权威；缺失时回退 store 记忆（存量兼容）。
 */

import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';

/** 清单文件相对主项目根的路径（.yuna 目录与记忆/附件目录约定同口径） */
export const WORKSPACE_REFS_FILE_REL = path.join('.yuna', 'references.json');

/** 清单文件形状（预留扩展字段，避免后续加元数据时破坏兼容） */
interface WorkspaceRefsFileShape {
  /** 参考项目绝对路径清单 */
  refs: string[];
}

/** 参考项目路径归一键（Windows 大小写不敏感；仅用于去重，不改变原始值） */
function normRefKey(p: string): string {
  return process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p);
}

/**
 * 读取工作区仓库内参考项目清单（同步；缺失/非法返回 null，交由调用方回退 store 记忆）。
 * 脏项（非字符串/空白）过滤、路径归一去重——保留合法数据而非整表拒绝。
 */
export function readWorkspaceRefsFile(mainRoot: string): string[] | null {
  if (!mainRoot || !mainRoot.trim()) {
    return null;
  }
  let raw: string;
  try {
    raw = fsSync.readFileSync(path.join(mainRoot, WORKSPACE_REFS_FILE_REL), 'utf-8');
  } catch {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }
  const refsRaw = (parsed as { refs?: unknown }).refs;
  if (!Array.isArray(refsRaw)) {
    return null;
  }
  const seen = new Set<string>();
  const refs: string[] = [];
  for (const item of refsRaw) {
    if (typeof item !== 'string' || !item.trim()) {
      continue;
    }
    const key = normRefKey(item);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    refs.push(item);
  }
  return refs;
}

/**
 * 写入工作区仓库内参考项目清单（自动创建 .yuna 目录；尽力而为，失败返回 false 不阻塞主流程）。
 * 空清单也显式落盘——「文件存在且为空」与「文件缺失」语义不同：前者表示用户已清空，
 * 后者表示无仓库文件（回退 store），防止已移除项经回退通道复活。
 */
export async function writeWorkspaceRefsFile(mainRoot: string, refs: string[]): Promise<boolean> {
  if (!mainRoot || !mainRoot.trim()) {
    return false;
  }
  try {
    const file = path.join(mainRoot, WORKSPACE_REFS_FILE_REL);
    await fs.mkdir(path.dirname(file), { recursive: true });
    const shape: WorkspaceRefsFileShape = { refs };
    await fs.writeFile(file, `${JSON.stringify(shape, null, 2)}\n`, 'utf-8');
    return true;
  } catch {
    return false;
  }
}

/**
 * 参考项目清单解析（文件优先）：仓库内清单存在时为权威；缺失回退 store 记忆（存量兼容）。
 * untitled/组合工作区无实体主根（mainRoot 空）时恒走 store 回退。
 */
export function resolveWorkspaceRefs(
  mainRoot: string | null | undefined,
  storeRefs: string[],
): string[] {
  if (!mainRoot) {
    return storeRefs;
  }
  const fileRefs = readWorkspaceRefsFile(mainRoot);
  return fileRefs ?? storeRefs;
}
