/**
 * fileLifecycleTools — 删除/移动/复制/建目录的可执行工具层。
 * 复用 fileLifecycleCore 的路径守卫、错误格式化与摘要函数，
 * 负责审批回调、变更前快照登记与文件触碰登记。
 */

import * as fs from 'fs';
import * as path from 'path';

import {
  fileToolError,
  evaluatePathGuard,
  formatCopySummary,
  formatDeleteSummary,
  formatFileToolError,
  formatMkdirSummary,
  formatMoveSummary,
  type FileToolError,
  type PathGuardValue,
} from './fileLifecycleCore';
// info 插件 fs 意图瀑布（删除前护栏 + 删除后观测）
import {
  deriveFsVersion,
  dispatchFsIntent,
  emitFsObserved,
  verifyFsGuard,
} from '../plugins/cordis/cordisFsIntentBridge';

/** 工具依赖：工作区根、守卫根与生命周期回调 */
export interface FileLifecycleToolDeps {
  /** 工作区主根：相对路径基于它解析 */
  workspaceRoot: string;
  /** 额外可写根 */
  writableExtraRoots?: string[];
  /** 计划保护根：命中即拒绝写入 */
  planGuardRoots?: string[];
  /** 审批回调：返回 true 放行 */
  approve: (
    action: 'delete' | 'move' | 'copy' | 'mkdir',
    absPath: string,
    detail?: string,
  ) => Promise<boolean>;
  /** 变更前快照（删除/移动源），缺省跳过 */
  registerSnapshot?: (relPath: string) => Promise<void>;
  /** 文件触碰登记，缺省跳过 */
  onFileTouch?: (relPath: string) => void;
}

/** 删除工具输入 */
export interface DeletePathInput {
  /** 目标路径（相对或绝对） */
  path: string;
  /** 是否递归删除目录 */
  recursive?: boolean;
}

/** 移动工具输入 */
export interface MovePathInput {
  /** 源路径 */
  from: string;
  /** 目标路径 */
  to: string;
  /** 是否允许覆盖既有目标 */
  overwrite?: boolean;
}

/** 复制工具输入 */
export interface CopyPathInput {
  /** 源路径 */
  from: string;
  /** 目标路径 */
  to: string;
  /** 是否允许覆盖既有目标 */
  overwrite?: boolean;
  /** 目录复制是否递归，默认 true */
  recursive?: boolean;
}

/** 建目录工具输入 */
export interface CreateDirectoryInput {
  /** 目标目录路径 */
  path: string;
  /** 是否递归创建缺失父目录，默认 true */
  recursive?: boolean;
}

/** 路径守卫结果：成功带规范化路径，失败带格式化错误文本 */
type PathGuardOutcome =
  | { ok: true; absPath: string; relativePath: string }
  | { ok: false; errorText: string };

/** 判断异常是否携带 errno code */
function isErrnoException(err: unknown): err is NodeJS.ErrnoException {
  return typeof err === 'object' && err !== null && 'code' in err;
}

/** 将 fs 异常映射为统一错误：ENOENT/EEXIST 单列，权限与未知类别归 unsupported */
function toFileToolError(err: unknown): FileToolError {
  // 提取 errno code 与可读消息
  const code = isErrnoException(err) ? err.code : undefined;
  const message = err instanceof Error ? err.message : String(err);
  // 按类别映射
  if (code === 'ENOENT') {
    return fileToolError('not_found', message);
  }
  if (code === 'EEXIST') {
    return fileToolError('already_exists', message);
  }
  if (code === 'EACCES' || code === 'EPERM' || code === 'EISDIR' || code === 'EMFILE' || code === 'ENOTEMPTY') {
    return fileToolError('unsupported', message);
  }
  // 兜底：未知错误统一归 unsupported
  return fileToolError('unsupported', message);
}

/** 将输入路径解析为绝对路径：相对路径基于工作区根；非字符串返回 null */
function resolveAgainstWorkspace(workspaceRoot: string, inputPath: unknown): string | null {
  if (typeof inputPath !== 'string' || inputPath.trim() === '') {
    return null;
  }
  return path.isAbsolute(inputPath) ? inputPath : path.resolve(workspaceRoot, inputPath);
}

/** 执行路径守卫：全部源/目标都必须过 evaluatePathGuard */
function runPathGuard(inputPath: unknown, deps: FileLifecycleToolDeps): PathGuardOutcome {
  // 相对路径先解析为绝对路径；非法入参给出结构化错误，避免底层 path.resolve 异常
  const resolved = resolveAgainstWorkspace(deps.workspaceRoot, inputPath);
  if (resolved === null) {
    return {
      ok: false,
      errorText: formatFileToolError(
        fileToolError('invalid_path', 'path must be a non-empty string'),
      ),
    };
  }
  const guard = evaluatePathGuard({
    absPath: resolved,
    workspaceRoot: deps.workspaceRoot,
    writableExtraRoots: deps.writableExtraRoots,
    planGuardRoots: deps.planGuardRoots,
  });
  // 失败直接给出格式化错误文本
  if (!guard.ok) {
    return { ok: false, errorText: formatFileToolError(guard) };
  }
  // 成功展开守卫值
  const value: PathGuardValue = guard.value;
  return { ok: true, absPath: value.absPath, relativePath: value.relativePath };
}

/** 读取路径状态；目标不存在或不可访问时返回 null */
async function statOrNull(target: string): Promise<fs.Stats | null> {
  try {
    return await fs.promises.stat(target);
  } catch {
    // 统一按缺失处理
    return null;
  }
}

/** 静默执行快照登记：抛错不阻塞变更 */
async function snapshotQuietly(register: FileLifecycleToolDeps['registerSnapshot'], relPath: string): Promise<void> {
  // 缺省跳过
  if (!register) return;
  try {
    await register(relPath);
  } catch {
    // 快照失败不影响主流程
  }
}

/** 静默执行文件触碰登记：抛错不影响已完成的变更 */
function touchQuietly(onTouch: FileLifecycleToolDeps['onFileTouch'], relPath: string): void {
  // 缺省跳过
  if (!onTouch) return;
  try {
    onTouch(relPath);
  } catch {
    // 登记失败不影响主流程
  }
}

/** 删除单个条目：递归目录走 rm，空目录走 rmdir，文件走 unlink */
async function removeEntry(target: string, isDirectory: boolean, recursive: boolean): Promise<void> {
  if (isDirectory) {
    // 递归删除整个目录树
    if (recursive) {
      await fs.promises.rm(target, { recursive: true });
      return;
    }
    // 仅删空目录
    await fs.promises.rmdir(target);
    return;
  }
  // 普通文件
  await fs.promises.unlink(target);
}

/** 复制单个条目：文件走 copyFile，目录走 cp（按需递归） */
async function copyEntry(params: {
  fromAbs: string;
  toAbs: string;
  isDirectory: boolean;
  overwrite: boolean;
  recursive: boolean;
}): Promise<void> {
  const { fromAbs, toAbs, isDirectory, overwrite, recursive } = params;
  // 目录复制走 cp
  if (isDirectory) {
    await fs.promises.cp(fromAbs, toAbs, { recursive, force: overwrite });
    return;
  }
  // 文件复制：overwrite 语义即允许覆盖目标
  await fs.promises.copyFile(fromAbs, toAbs);
}

/** 删除文件或目录：非空目录必须显式 recursive，空目录可直接删 */
export async function executeDeletePath(input: DeletePathInput, deps: FileLifecycleToolDeps): Promise<string> {
  // 路径守卫
  const guard = runPathGuard(input.path, deps);
  if (!guard.ok) return guard.errorText;
  const { absPath, relativePath } = guard;
  // 观测目标现状
  const stat = await statOrNull(absPath);
  // 目标不存在
  if (stat === null) {
    return formatFileToolError(fileToolError('not_found', `path not found: ${relativePath}`));
  }
  // 是否目录
  const isDirectory = stat.isDirectory();
  // 非空目录必须显式 recursive
  if (isDirectory && input.recursive !== true) {
    const entries = await fs.promises.readdir(absPath);
    if (entries.length > 0) {
      return formatFileToolError(
        fileToolError('recursive_required', `directory is not empty; pass recursive: true to delete: ${relativePath}`),
      );
    }
  }
  // 审批：变更前必经，detail 描述目标形态
  const detail = isDirectory && input.recursive === true ? 'directory (recursive)' : isDirectory ? 'directory' : 'file';
  const approved = await deps.approve('delete', absPath, detail);
  if (!approved) {
    return formatFileToolError(fileToolError('approval_denied', `delete denied by approval: ${relativePath}`));
  }
  // 变更前快照（静默）
  await snapshotQuietly(deps.registerSnapshot, relativePath);
  // 插件 fs 删除意图（删除前）：插件可要求「版本未变才删除」
  try {
    const intent = await dispatchFsIntent({ event: 'fs/delete-intent', absPath });
    if (intent.claimed && intent.guard) {
      const violation = verifyFsGuard({
        absPath,
        guard: intent.guard,
        currentVersion: deriveFsVersion(absPath),
      });
      if (violation) {
        return formatFileToolError(fileToolError('approval_denied', violation));
      }
    }
  } catch (error) {
    return formatFileToolError(
      fileToolError(
        'approval_denied',
        `plugin rejected delete: ${error instanceof Error ? error.message : String(error)}`,
      ),
    );
  }
  // 执行删除
  try {
    await removeEntry(absPath, isDirectory, input.recursive === true);
  } catch (err) {
    return formatFileToolError(toFileToolError(err));
  }
  // 插件 fs 观测（删除后）：目标不再存在
  emitFsObserved({ absPath, observation: { kind: 'absent' } });
  // 触碰登记
  touchQuietly(deps.onFileTouch, relativePath);
  // 成功摘要
  return formatDeleteSummary(relativePath, isDirectory ? 'directory' : 'file');
}

/** 移动文件或目录：目标冲突按 overwrite 判定，EXDEV 降级 copy+delete */
export async function executeMovePath(input: MovePathInput, deps: FileLifecycleToolDeps): Promise<string> {
  // 源与目标分别守卫
  const fromGuard = runPathGuard(input.from, deps);
  if (!fromGuard.ok) return fromGuard.errorText;
  const toGuard = runPathGuard(input.to, deps);
  if (!toGuard.ok) return toGuard.errorText;
  const { absPath: fromAbs, relativePath: fromRel } = fromGuard;
  const { absPath: toAbs, relativePath: toRel } = toGuard;
  // 源必须存在
  const fromStat = await statOrNull(fromAbs);
  if (fromStat === null) {
    return formatFileToolError(fileToolError('not_found', `source not found: ${fromRel}`));
  }
  // 目标存在且未允许覆盖
  const toStat = await statOrNull(toAbs);
  if (toStat !== null && input.overwrite !== true) {
    return formatFileToolError(fileToolError('already_exists', `target already exists: ${toRel}`));
  }
  // 审批：detail 描述目标与覆盖语义
  const detail = `move to ${toRel}${toStat !== null ? '; overwrite existing' : ''}`;
  const approved = await deps.approve('move', fromAbs, detail);
  if (!approved) {
    return formatFileToolError(fileToolError('approval_denied', `move denied by approval: ${fromRel} -> ${toRel}`));
  }
  // 变更前快照（源路径，静默）
  await snapshotQuietly(deps.registerSnapshot, fromRel);
  // 执行移动：rename 优先，跨设备降级复制后删源
  try {
    // 覆盖语义：先移除既有目标
    if (toStat !== null) {
      await removeEntry(toAbs, toStat.isDirectory(), true);
    }
    try {
      // 同设备直接重命名
      await fs.promises.rename(fromAbs, toAbs);
    } catch (err) {
      // 非跨设备错误直接上抛
      if (!isErrnoException(err) || err.code !== 'EXDEV') throw err;
      // 跨设备：复制到目标后删除源
      await copyEntry({ fromAbs, toAbs, isDirectory: fromStat.isDirectory(), overwrite: true, recursive: true });
      await removeEntry(fromAbs, fromStat.isDirectory(), true);
    }
  } catch (err) {
    return formatFileToolError(toFileToolError(err));
  }
  // 触碰登记（目标路径）
  touchQuietly(deps.onFileTouch, toRel);
  // 成功摘要
  return formatMoveSummary(fromRel, toRel);
}

/** 复制文件或目录：目标冲突按 overwrite 判定，文件摘要附字节数 */
export async function executeCopyPath(input: CopyPathInput, deps: FileLifecycleToolDeps): Promise<string> {
  // 源与目标分别守卫
  const fromGuard = runPathGuard(input.from, deps);
  if (!fromGuard.ok) return fromGuard.errorText;
  const toGuard = runPathGuard(input.to, deps);
  if (!toGuard.ok) return toGuard.errorText;
  const { absPath: fromAbs, relativePath: fromRel } = fromGuard;
  const { absPath: toAbs, relativePath: toRel } = toGuard;
  // 源必须存在
  const fromStat = await statOrNull(fromAbs);
  if (fromStat === null) {
    return formatFileToolError(fileToolError('not_found', `source not found: ${fromRel}`));
  }
  // 目标存在且未允许覆盖
  const toStat = await statOrNull(toAbs);
  if (toStat !== null && input.overwrite !== true) {
    return formatFileToolError(fileToolError('already_exists', `target already exists: ${toRel}`));
  }
  // 审批：detail 描述目标与覆盖语义
  const detail = `copy to ${toRel}${toStat !== null ? '; overwrite existing' : ''}`;
  const approved = await deps.approve('copy', fromAbs, detail);
  if (!approved) {
    return formatFileToolError(fileToolError('approval_denied', `copy denied by approval: ${fromRel} -> ${toRel}`));
  }
  // 执行复制：目录默认递归
  try {
    await copyEntry({
      fromAbs,
      toAbs,
      isDirectory: fromStat.isDirectory(),
      overwrite: input.overwrite === true,
      recursive: input.recursive ?? true,
    });
  } catch (err) {
    return formatFileToolError(toFileToolError(err));
  }
  // 文件复制附字节数；目录缺省
  let bytes: number | undefined;
  if (!fromStat.isDirectory()) {
    const copied = await statOrNull(toAbs);
    bytes = copied?.size;
  }
  // 触碰登记（目标路径）
  touchQuietly(deps.onFileTouch, toRel);
  // 成功摘要
  return formatCopySummary(fromRel, toRel, bytes);
}

/** 创建目录：已存在目录幂等返回，已存在文件报冲突，默认递归 */
export async function executeCreateDirectory(input: CreateDirectoryInput, deps: FileLifecycleToolDeps): Promise<string> {
  // 路径守卫
  const guard = runPathGuard(input.path, deps);
  if (!guard.ok) return guard.errorText;
  const { absPath, relativePath } = guard;
  // 观测目标现状：已存在时判定幂等或冲突
  const stat = await statOrNull(absPath);
  // 已存在且是目录：幂等返回摘要（无实际变更，不审批不登记）
  if (stat !== null && stat.isDirectory()) {
    return formatMkdirSummary(relativePath);
  }
  // 已存在且是文件：冲突
  if (stat !== null) {
    return formatFileToolError(fileToolError('already_exists', `target exists and is a file: ${relativePath}`));
  }
  // 审批：变更前必经，detail 描述递归语义
  const detail = input.recursive === false ? 'directory (non-recursive)' : 'directory (recursive)';
  const approved = await deps.approve('mkdir', absPath, detail);
  if (!approved) {
    return formatFileToolError(fileToolError('approval_denied', `mkdir denied by approval: ${relativePath}`));
  }
  // 建目录：默认递归
  try {
    await fs.promises.mkdir(absPath, { recursive: input.recursive !== false });
  } catch (err) {
    return formatFileToolError(toFileToolError(err));
  }
  // 触碰登记
  touchQuietly(deps.onFileTouch, relativePath);
  // 成功摘要
  return formatMkdirSummary(relativePath);
}
