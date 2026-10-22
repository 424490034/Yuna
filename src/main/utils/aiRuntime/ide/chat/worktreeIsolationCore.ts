/**
 * worktreeIsolationCore — 任务隔离工作区生命周期纯核心。
 *
 * 隔离目录必须落在主工作区之外，否则结论标记为未隔离且不创建目录；
 * 产出以相对路径回收；清理失败不影响结果回收，错误写入说明文案。
 */

import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

/** 隔离工作区描述 */
export interface IsolationWorkspace {
  /** 隔离根目录 */
  root: string;
  /** 任务 id */
  taskId: string;
  /** 创建时间 */
  createdAt: number;
}

/** 隔离结论 */
export interface IsolationOutcome {
  /** 隔离目录路径 */
  workspacePath: string;
  /** 产出文件（相对路径） */
  artifacts: string[];
  /** 是否与主工作区隔离（目录不同） */
  isolated: boolean;
  /** 说明 */
  message: string;
}

/** 隔离执行器配置 */
export interface IsolationRunnerOptions {
  /** 主工作区根 */
  mainRoot: string;
  /** 隔离根目录（缺省在主工作区同级 `.worktree` 下） */
  isolationRoot?: string;
  /** 创建隔离目录（可注入，便于测试） */
  createWorkspace?: (path: string) => Promise<void> | void;
  /** 清理隔离目录（可注入） */
  removeWorkspace?: (path: string) => Promise<void> | void;
  /** 产出收集（可注入） */
  collectArtifacts?: (path: string) => string[];
}

/** 回收参数 */
export interface IsolationCollectOptions {
  /** 是否清理隔离目录（缺省不清理，保留目录供排查） */
  cleanup?: boolean;
}

/** 隔离执行器 */
export interface IsolationRunner {
  /** 创建隔离工作区 */
  prepare(taskId: string): Promise<IsolationWorkspace>;
  /** 回收结果（产出清单 + 可选清理） */
  collect(
    workspace: IsolationWorkspace,
    options?: IsolationCollectOptions,
  ): Promise<IsolationOutcome>;
}

/** 缺省隔离根目录名 */
const DEFAULT_ISOLATION_DIR_NAME = '.worktree';

/** 归一化路径分隔符为正斜杠 */
function toPosix(value: string): string {
  return value.replace(/\\/g, '/');
}

/** 判断子路径是否位于父路径之内（含相等） */
function isInside(parent: string, child: string): boolean {
  const parentPath = path.resolve(parent);
  const childPath = path.resolve(child);
  if (parentPath === childPath) {
    return true;
  }
  const relative = path.relative(parentPath, childPath);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/** 归一化任务 id 为目录名片段 */
function sanitizeTaskId(taskId: string): string {
  const cleaned = taskId
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'task';
}

/** 计算任务 id 短指纹，保证不同任务落到不同隔离目录 */
function shortDigest(value: string): string {
  return createHash('sha1').update(value).digest('hex').slice(0, 8);
}

/** 解析隔离根目录：缺省取主工作区同级的 `.worktree` */
function resolveIsolationRoot(mainRoot: string, isolationRoot: string | undefined): string {
  const trimmed = isolationRoot?.trim();
  if (trimmed) {
    return path.resolve(trimmed);
  }
  return path.join(path.dirname(path.resolve(mainRoot)), DEFAULT_ISOLATION_DIR_NAME);
}

/** 归一化错误描述 */
function describeError(error: unknown): string {
  if (error instanceof Error) {
    return error.message || error.name;
  }
  return String(error);
}

/** 默认创建隔离目录 */
async function defaultCreateWorkspace(target: string): Promise<void> {
  await fs.mkdir(target, { recursive: true });
}

/** 默认清理隔离目录 */
async function defaultRemoveWorkspace(target: string): Promise<void> {
  await fs.rm(target, { recursive: true, force: true });
}

/** 默认收集产出：递归遍历目录并返回相对路径 */
async function defaultCollectArtifacts(target: string): Promise<string[]> {
  const collected: string[] = [];
  const walk = async (dir: string, prefix: string): Promise<void> => {
    let entries: Array<{ name: string; isDirectory(): boolean; isFile(): boolean }> = [];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        await walk(path.join(dir, entry.name), relative);
      } else if (entry.isFile()) {
        collected.push(relative);
      }
    }
  };
  await walk(target, '');
  return collected.sort();
}

/** 归一化产出清单：统一相对路径、去重、剔除越界项 */
function normalizeArtifacts(raw: readonly string[], workspacePath: string): string[] {
  const collected: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const text = String(item ?? '').trim();
    if (!text) {
      continue;
    }
    let value = toPosix(text);
    if (path.isAbsolute(text)) {
      value = toPosix(path.relative(path.resolve(workspacePath), path.resolve(text)));
    }
    value = value.replace(/^\.\//, '');
    if (!value || value === '.' || value.startsWith('..') || seen.has(value)) {
      continue;
    }
    seen.add(value);
    collected.push(value);
  }
  return collected;
}

/** 创建隔离执行器：准备隔离目录、回收产出 */
export function createIsolationRunner(options: IsolationRunnerOptions): IsolationRunner {
  const mainRoot = path.resolve(options.mainRoot);
  const isolationRoot = resolveIsolationRoot(mainRoot, options.isolationRoot);
  const createWorkspace = options.createWorkspace ?? defaultCreateWorkspace;
  const removeWorkspace = options.removeWorkspace ?? defaultRemoveWorkspace;
  const collector = options.collectArtifacts ?? defaultCollectArtifacts;

  /** 创建隔离工作区：仅在目录位于主工作区之外时创建 */
  const prepare = async (taskId: string): Promise<IsolationWorkspace> => {
    const trimmed = taskId.trim();
    if (!trimmed) {
      throw new Error('隔离任务 id 不能为空');
    }
    const workspacePath = path.join(
      isolationRoot,
      `${sanitizeTaskId(trimmed)}-${shortDigest(trimmed)}`,
    );
    if (!isInside(mainRoot, workspacePath)) {
      await createWorkspace(workspacePath);
    }
    return {
      root: workspacePath,
      taskId: trimmed,
      createdAt: Date.now(),
    };
  };

  /** 回收结果：产出清单 + 可选清理，清理失败不影响产出 */
  const collect = async (
    workspace: IsolationWorkspace,
    collectOptions: IsolationCollectOptions = {},
  ): Promise<IsolationOutcome> => {
    const workspacePath = path.resolve(workspace.root);
    const isolated = !isInside(mainRoot, workspacePath);
    const raw = await collector(workspacePath);
    const artifacts = normalizeArtifacts(raw, workspacePath);
    const notes: string[] = [];
    if (!isolated) {
      notes.push(`隔离目录位于主工作区内部，未形成真实隔离：${workspacePath}`);
    }
    if (collectOptions.cleanup === true) {
      try {
        await removeWorkspace(workspacePath);
      } catch (error) {
        notes.push(`隔离目录清理失败：${describeError(error)}`);
      }
    }
    const summary = `已回收 ${artifacts.length} 项产出（隔离目录：${workspacePath}）`;
    return {
      workspacePath,
      artifacts,
      isolated,
      message: notes.length > 0 ? `${summary}；${notes.join('；')}` : summary,
    };
  };

  return { prepare, collect };
}
