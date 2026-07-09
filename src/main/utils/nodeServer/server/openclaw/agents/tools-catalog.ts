/**
 * 工具目录接口
 * 通过 Gateway RPC 获取可用工具列表
 */
import { safeRpc } from '../instance';
import type { LogicFuncProps } from '../../../router';

/* 工具目录中的工具项 */
interface CatalogTool {
  id: string;
  label: string;
  description: string;
  source: 'core' | 'plugin';
  pluginId?: string;
  optional?: boolean;
  defaultProfiles: string[];
}

/* 工具目录中的分组 */
interface CatalogGroup {
  id: string;
  label: string;
  source: 'core' | 'plugin';
  pluginId?: string;
  tools: CatalogTool[];
}

/* 工具 Profile 选项 */
interface CatalogProfile {
  id: string;
  label: string;
}

/* Gateway tools.catalog 响应结构 */
interface ToolsCatalogResult {
  agentId: string;
  profiles: CatalogProfile[];
  groups: CatalogGroup[];
}

/* 请求参数 */
interface ToolsCatalogParams {
  agentId?: string;
  includePlugins?: boolean;
}

/** 获取工具目录（通过 Gateway RPC） */
async function getToolsCatalog({
  requestBody,
}: LogicFuncProps<Record<string, unknown>, unknown>) {
  const body = (requestBody.body || {}) as Record<string, unknown>;
  const agentId = typeof body.agentId === 'string' ? body.agentId : undefined;
  const includePlugins = typeof body.includePlugins === 'boolean' ? body.includePlugins : true;

  try {
    const result = await safeRpc<ToolsCatalogResult>('tools.catalog', {
      agentId,
      includePlugins,
    } as ToolsCatalogParams, 8000);

    return { success: true, ...result };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}

export default getToolsCatalog;
