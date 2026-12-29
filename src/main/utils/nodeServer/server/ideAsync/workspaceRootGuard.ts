/**
 * @file 工作区根目录守卫：禁止选择 Yuna 应用数据目录或软件安装目录及其父目录/子目录
 * info 数据目录取 bootstrap 写入的 YUNA_USER_DATA_DIR；未设置时（测试等）不拦截
 * info DSH Windows 沙箱会给工作区根写入常驻 Low 完整性标签并由目录继承；
 * info 工作区与安装目录重叠会把 yuna.exe 标成 Low，导致程序运行后写盘 EPERM
 */
import fs from 'node:fs';
import path from 'node:path';
import { getElectronRuntime } from '../../../electronRuntime';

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
 * 解析用于比较的规范路径：已存在路径取真实路径，防止符号链接/目录联接绕过守卫
 * @param value 原始路径
 * @returns 规范路径；不存在时退回 resolve 结果
 */
function resolveComparablePath(value: string): string {
  const resolved = path.resolve(value);
  try {
    return fs.realpathSync.native(resolved);
  } catch {
    return resolved;
  }
}

/**
 * 解析打包运行时的软件安装目录
 * info 通过应用资源是否位于可执行文件安装树内判定打包态，不依赖可能误报的 app.isPackaged；
 * info 开发态返回 undefined，避免把 Electron 依赖目录或源码仓库误判为安装目录
 * @returns 安装目录绝对路径；非打包运行返回 undefined
 */
export function resolveInstalledAppDir(): string | undefined {
  if (process.env.YUNA_DEBUG_FORCE_DEV === '1') {
    return undefined;
  }
  const app = getElectronRuntime().app;
  if (!app || typeof app.getAppPath !== 'function') {
    return undefined;
  }
  const appPath = app.getAppPath();
  if (!appPath) {
    return undefined;
  }
  const execDir = path.dirname(process.execPath);
  const packaged =
    isPathInsideDirectory(execDir, appPath) ||
    isPathInsideDirectory(path.dirname(execDir), appPath);
  return packaged ? execDir : undefined;
}

/**
 * 缺省安装目录：优先显式环境变量，其次按打包运行态解析
 * @returns 安装目录绝对路径或 undefined
 */
function defaultInstallDir(): string | undefined {
  const fromEnv = process.env.YUNA_INSTALL_DIR?.trim();
  return fromEnv || resolveInstalledAppDir();
}

/**
 * 校验工作区根目录是否与软件安装目录重叠
 * @param target 候选工作区根
 * @param installDir 软件安装目录（默认读取 YUNA_INSTALL_DIR 或按打包运行态解析）
 * @returns 不重叠时 ok；位于安装目录内或包含安装目录时返回错误码
 */
export function guardWorkspaceInstallDir(
  target: string,
  installDir: string | undefined = defaultInstallDir(),
): WorkspaceRootGuardResult {
  const installRoot = installDir?.trim();
  if (!installRoot) {
    return { ok: true };
  }
  const resolvedInstall = resolveComparablePath(installRoot);
  const resolvedTarget = resolveComparablePath(target);
  if (isPathInsideDirectory(resolvedInstall, resolvedTarget)) {
    return { ok: false, error: 'workspace-in-install-dir' };
  }
  if (isPathInsideDirectory(resolvedTarget, resolvedInstall)) {
    return { ok: false, error: 'workspace-contains-install-dir' };
  }
  return { ok: true };
}

/**
 * 校验工作区根目录是否可选
 * @param target 候选工作区根
 * @param userDataDir 应用数据目录（默认读 process.env.YUNA_USER_DATA_DIR）
 * @param installDir 软件安装目录（默认读取 YUNA_INSTALL_DIR 或按打包运行态解析）
 * @returns 可选时 ok；否则返回错误码
 */
export function guardWorkspaceRoot(
  target: string,
  userDataDir: string | undefined = process.env.YUNA_USER_DATA_DIR,
  installDir: string | undefined = defaultInstallDir(),
): WorkspaceRootGuardResult {
  const resolvedTarget = resolveComparablePath(target);
  const dataDir = userDataDir?.trim();
  if (dataDir) {
    const resolvedData = resolveComparablePath(dataDir);
    if (isPathInsideDirectory(resolvedData, resolvedTarget)) {
      return { ok: false, error: 'workspace-in-user-data' };
    }
    if (isPathInsideDirectory(resolvedTarget, resolvedData)) {
      return { ok: false, error: 'workspace-contains-user-data' };
    }
  }
  return guardWorkspaceInstallDir(target, installDir);
}
