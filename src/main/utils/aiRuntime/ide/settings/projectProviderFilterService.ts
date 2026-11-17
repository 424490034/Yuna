// info 项目层 provider 过滤服务：按工作区读取设置分层并解析过滤结果
import { aiLogger } from '../../../logger';
import {
  emptyProjectProviderFilter,
  resolveProjectProviderFilter,
  type ProjectProviderFilter,
} from './projectProviderFilterCore';
import { readScopedSettingsLayersReady } from './settingsScopedService';

/** 服务解析输入 */
export interface ResolveWorkspaceProjectProviderFilterInput {
  /** 工作区根目录（缺省表示无工作区） */
  readonly workspaceRoot?: string;
  /** 匹配工作目录（缺省取工作区根目录） */
  readonly cwd?: string;
}

/**
 * 解析指定工作区的项目层 provider 过滤。
 * 无工作区、首次加载失败或快照不可用时返回默认关闭（既有行为完全不变）。
 */
export async function resolveWorkspaceProjectProviderFilter(
  input: ResolveWorkspaceProjectProviderFilterInput,
): Promise<ProjectProviderFilter> {
  const workspaceRoot = input.workspaceRoot?.trim();
  if (!workspaceRoot) {
    return emptyProjectProviderFilter();
  }
  try {
    const layers = await readScopedSettingsLayersReady(workspaceRoot);
    return resolveProjectProviderFilter({
      layers,
      cwd: input.cwd?.trim() || workspaceRoot,
      platform: process.platform,
    });
  } catch (error) {
    aiLogger.warn(
      `[ide-settings] 项目层 provider 过滤读取失败，按默认关闭处理: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    return emptyProjectProviderFilter();
  }
}
