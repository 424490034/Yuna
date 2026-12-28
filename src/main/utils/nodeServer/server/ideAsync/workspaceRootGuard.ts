/**
 * @file 工作区根目录守卫：禁止把 Yuna 应用数据目录（yuna_database）或其父目录选为工作区
 * info 数据目录取 bootstrap 写入的 YUNA_USER_DATA_DIR；未设置时（测试等）不拦截
 */
import path from 'node:path';

/** 工作区根目录校验结果 */
export type WorkspaceRootGuardResult = { ok: true } | { ok: false; error: string };

/**
 * 判定 candidate 是否等于 parent 或位于 parent 之内
 * @param parent 父目录
 * @param candidate 候选目录
 * @returns 是否位于父目录（含相等）
 */
export function isPathInsideDirectory(parent: string, candidate: string): boolean {
  const parentAbs = path.resolve(parent);
  const candidateAbs = path.resolve(candidate);
  const relative = path.relative(parentAbs, candidateAbs);
  if (relative === '') {
    return true;
  }
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

/**
 * 校验工作区根目录是否可选
 * @param target 候选工作区根
 * @param userDataDir 应用数据目录（默认读 process.env.YUNA_USER_DATA_DIR）
 * @returns 可选时 ok；否则返回错误码
 */
export function guardWorkspaceRoot(
  target: string,
  userDataDir: string | undefined = process.env.YUNA_USER_DATA_DIR,
): WorkspaceRootGuardResult {
  const dataDir = userDataDir?.trim();
  if (!dataDir) {
    return { ok: true };
  }
  const resolvedData = path.resolve(dataDir);
  const resolvedTarget = path.resolve(target);
  if (isPathInsideDirectory(resolvedData, resolvedTarget)) {
    return { ok: false, error: 'workspace-in-user-data' };
  }
  if (isPathInsideDirectory(resolvedTarget, resolvedData)) {
    return { ok: false, error: 'workspace-contains-user-data' };
  }
  return { ok: true };
}
