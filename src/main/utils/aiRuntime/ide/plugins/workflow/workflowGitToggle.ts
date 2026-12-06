/**
 * workflowGitToggle — git 保存开关的真实执行（有 IO）。
 *
 * 执行 `git add`（stage）或追加 `.git/info/exclude`（exclude）；非 git 仓库直接降级。
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { aiLogger } from '../../../../logger';
import {
  buildGitExcludeAppend,
  planWorkflowGitToggle,
  type WorkflowGitToggleMode,
  type WorkflowGitTogglePlan,
} from './workflowGitToggleCore';

/** 执行结果 */
export interface WorkflowGitToggleResult {
  /** 计划（含实际生效档位） */
  plan: WorkflowGitTogglePlan;
  /** 是否执行成功（降级也视为成功） */
  ok: boolean;
  /** 失败原因 */
  error?: string;
}

/**
 * 判断目录是否为 git 仓库（存在 .git）
 *
 * @param workspaceRoot 工作区根
 * @returns 是否 git 仓库
 */
export function isGitRepository(workspaceRoot: string): boolean {
  try {
    return fs.existsSync(path.join(path.resolve(workspaceRoot), '.git'));
  } catch {
    return false;
  }
}

/**
 * 执行 git add（暂存指定路径）
 *
 * @param workspaceRoot 工作区根
 * @param paths 相对路径
 * @returns 是否成功
 */
function stagePaths(workspaceRoot: string, paths: readonly string[]): Promise<{ ok: boolean; error?: string }> {
  return new Promise((resolve) => {
    execFile(
      'git',
      ['add', '--', ...paths],
      { cwd: path.resolve(workspaceRoot), windowsHide: true, timeout: 30_000 },
      (error) => {
        if (error) {
          resolve({ ok: false, error: error.message });
          return;
        }
        resolve({ ok: true });
      },
    );
  });
}

/**
 * 把路径追加到 `.git/info/exclude`
 *
 * @param workspaceRoot 工作区根
 * @param paths 相对路径
 * @returns 是否成功
 */
function appendGitExclude(workspaceRoot: string, paths: readonly string[]): { ok: boolean; error?: string } {
  const excludePath = path.join(path.resolve(workspaceRoot), '.git', 'info', 'exclude');
  try {
    fs.mkdirSync(path.dirname(excludePath), { recursive: true });
    const existing = fs.existsSync(excludePath) ? fs.readFileSync(excludePath, 'utf8') : '';
    const append = buildGitExcludeAppend(paths, existing);
    if (!append) {
      return { ok: true };
    }
    fs.appendFileSync(excludePath, append, 'utf8');
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * 执行 git 保存开关
 *
 * @param params 档位、工作区与路径
 * @returns 执行结果
 */
export async function applyWorkflowGitToggle(params: {
  /** 用户选择档位 */
  mode: WorkflowGitToggleMode;
  /** 工作区根 */
  workspaceRoot: string;
  /** 待处理相对路径 */
  paths: readonly string[];
}): Promise<WorkflowGitToggleResult> {
  const plan = planWorkflowGitToggle({
    mode: params.mode,
    isGitRepository: isGitRepository(params.workspaceRoot),
    paths: params.paths,
  });
  if (plan.effectiveMode === 'none') {
    return { plan, ok: true };
  }
  if (plan.effectiveMode === 'stage') {
    const result = await stagePaths(params.workspaceRoot, plan.stagePaths);
    if (!result.ok) {
      aiLogger.warn(`[workflow] git add 失败：${result.error ?? 'unknown'}`);
    }
    return { plan, ok: result.ok, ...(result.error ? { error: result.error } : {}) };
  }
  const result = appendGitExclude(params.workspaceRoot, plan.excludePaths);
  if (!result.ok) {
    aiLogger.warn(`[workflow] 写入 git exclude 失败：${result.error ?? 'unknown'}`);
  }
  return { plan, ok: result.ok, ...(result.error ? { error: result.error } : {}) };
}
