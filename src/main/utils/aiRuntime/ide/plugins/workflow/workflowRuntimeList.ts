/**
 * workflowRuntimeList — 从已激活插件聚合工作流，并读取工作区初始化清单（有 IO）。
 *
 * 口径：
 *   - 工作流来源 = 已激活插件贡献中的 `workflow` 段（未启用插件的声明不出现）
 *   - 初始化状态 = 工作区 `.yuna/workflows.json` 的启用清单（用户意图侧状态）
 *   - 无工作区时只返回未初始化视图（# 菜单不可用，符合单激活语义）
 */
import fs from 'node:fs';
import path from 'node:path';

import { aiLogger } from '../../../../logger';
import { listPluginActivations } from '../pluginRuntimeController';
import {
  buildWorkflowViews,
  listActivatableWorkflows,
  type WorkflowContribution,
  type WorkflowView,
} from './workflowContributionCore';

/** 工作区工作流状态文件名（.yuna 下） */
const WORKSPACE_WORKFLOW_STATE_FILE = 'workflows.json';

/** 工作区初始化清单条目 */
export interface WorkspaceWorkflowEntry {
  /** 工作流 id */
  id: string;
  /** 初始化时间（ISO 字符串） */
  initializedAt: string;
  /** 初始化时的插件版本 */
  version?: string;
}

/** 工作区工作流状态文件形状 */
interface WorkspaceWorkflowState {
  /** 已初始化工作流 */
  workflows: WorkspaceWorkflowEntry[];
}

/**
 * 读取工作区初始化清单（缺失或损坏返回空）
 *
 * @param workspaceRoot 工作区根目录（null 表示无工作区）
 * @returns 初始化条目
 */
export function readWorkspaceWorkflowEntries(
  workspaceRoot: string | null,
): WorkspaceWorkflowEntry[] {
  if (!workspaceRoot) {
    return [];
  }
  const statePath = path.join(path.resolve(workspaceRoot), '.yuna', WORKSPACE_WORKFLOW_STATE_FILE);
  try {
    if (!fs.existsSync(statePath)) {
      return [];
    }
    const parsed = JSON.parse(fs.readFileSync(statePath, 'utf8').replace(/^\uFEFF/, '')) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return [];
    }
    const workflows = (parsed as WorkspaceWorkflowState).workflows;
    if (!Array.isArray(workflows)) {
      return [];
    }
    return workflows.filter(
      (item): item is WorkspaceWorkflowEntry =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as WorkspaceWorkflowEntry).id === 'string' &&
        (item as WorkspaceWorkflowEntry).id.trim().length > 0,
    );
  } catch (error) {
    aiLogger.warn(
      `[ide-plugin] 工作区工作流清单读取失败 ${statePath}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    return [];
  }
}

/**
 * 写入工作区初始化清单（原子写，自动建目录）
 *
 * @param workspaceRoot 工作区根目录
 * @param entries 初始化条目
 * @returns 是否写入成功
 */
export function writeWorkspaceWorkflowEntries(
  workspaceRoot: string,
  entries: readonly WorkspaceWorkflowEntry[],
): boolean {
  const yunaDir = path.join(path.resolve(workspaceRoot), '.yuna');
  const statePath = path.join(yunaDir, WORKSPACE_WORKFLOW_STATE_FILE);
  const tmpPath = `${statePath}.tmp`;
  try {
    fs.mkdirSync(yunaDir, { recursive: true });
    const state: WorkspaceWorkflowState = { workflows: [...entries] };
    fs.writeFileSync(tmpPath, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
    fs.renameSync(tmpPath, statePath);
    return true;
  } catch (error) {
    aiLogger.warn(
      `[ide-plugin] 工作区工作流清单写入失败 ${statePath}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    try {
      fs.rmSync(tmpPath, { force: true });
    } catch {
      // info 临时文件清理失败不影响主流程
    }
    return false;
  }
}

/**
 * 收集已激活插件声明的工作流
 *
 * @returns 工作流贡献列表
 */
export function collectActivatedWorkflows(): WorkflowContribution[] {
  const out: WorkflowContribution[] = [];
  for (const activation of listPluginActivations()) {
    const workflow = activation.contribution.workflow;
    if (workflow) {
      out.push(workflow);
    }
  }
  // info 同 id 只保留首个（先激活者优先），避免 # 菜单出现重复项
  const seen = new Set<string>();
  return out.filter((workflow) => {
    if (seen.has(workflow.id)) {
      return false;
    }
    seen.add(workflow.id);
    return true;
  });
}

/**
 * 读取指定工作流 id 的贡献声明（激活入口用）
 *
 * @param workflowId 工作流 id
 * @returns 工作流声明；未激活或不存在时 null
 */
export function readActivatedWorkflowContribution(workflowId: string): WorkflowContribution | null {
  return collectActivatedWorkflows().find((workflow) => workflow.id === workflowId) ?? null;
}

/**
 * 列出工作流视图（含初始化状态）
 *
 * @param workspaceRoot 工作区根目录（null 表示无工作区）
 * @returns 全部视图
 */
export function listWorkflowViews(workspaceRoot: string | null): WorkflowView[] {
  const entries = readWorkspaceWorkflowEntries(workspaceRoot);
  return buildWorkflowViews(
    collectActivatedWorkflows(),
    new Set(entries.map((entry) => entry.id)),
  );
}

/**
 * 列出可用于 # 菜单的工作流（仅已初始化，过滤未初始化）
 *
 * @param workspaceRoot 工作区根目录
 * @returns 已初始化视图
 */
export function listInitializedWorkflowViews(workspaceRoot: string | null): WorkflowView[] {
  return listActivatableWorkflows(listWorkflowViews(workspaceRoot));
}

/**
 * 标记工作流为已初始化（幂等）
 *
 * @param workspaceRoot 工作区根目录
 * @param entry 初始化条目
 * @returns 是否写入成功
 */
export function markWorkflowInitialized(
  workspaceRoot: string,
  entry: WorkspaceWorkflowEntry,
): boolean {
  const existing = readWorkspaceWorkflowEntries(workspaceRoot);
  const rest = existing.filter((item) => item.id !== entry.id);
  return writeWorkspaceWorkflowEntries(workspaceRoot, [...rest, entry]);
}

/**
 * 移除工作流初始化标记
 *
 * @param workspaceRoot 工作区根目录
 * @param workflowId 工作流 id
 * @returns 是否写入成功
 */
export function unmarkWorkflowInitialized(workspaceRoot: string, workflowId: string): boolean {
  const existing = readWorkspaceWorkflowEntries(workspaceRoot);
  return writeWorkspaceWorkflowEntries(
    workspaceRoot,
    existing.filter((item) => item.id !== workflowId),
  );
}
