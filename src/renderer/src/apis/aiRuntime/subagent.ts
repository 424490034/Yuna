// info 子智能体管理前端 API hooks
import { useCallback } from 'react';
import { useRequest } from '../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../consts/request';
import type {
  SubagentListResponse,
  CreateCustomAgentParams,
  UpdateCustomAgentParams,
  AgentConfig,
} from '../../../../main/utils/aiRuntime/agents/subagents/types';

// info 列出全部子智能体（自动拉取）
export const useSubagentList = () =>
  useRequest<SubagentListResponse>(
    {
      url: NodeIPCServerUrl.SubagentList,
      method: 'post',
    },
    { manual: false },
  );

// info 创建自定义子智能体（手动触发）
export const useSubagentCreate = () =>
  useRequest<{ data: { agent: AgentConfig } }, CreateCustomAgentParams>(
    {
      url: NodeIPCServerUrl.SubagentCreate,
      method: 'post',
    },
    { manual: true },
  );

// info 更新自定义子智能体
export const useSubagentUpdate = () =>
  useRequest<
    { data: { agent: AgentConfig } },
    UpdateCustomAgentParams
  >(
    {
      url: NodeIPCServerUrl.SubagentUpdate,
      method: 'post',
    },
    { manual: true },
  );

// info 删除自定义子智能体
export const useSubagentRemove = () =>
  useRequest<{ data: { success: boolean } }, { agentId: string }>(
    {
      url: NodeIPCServerUrl.SubagentDelete,
      method: 'post',
    },
    { manual: true },
  );

// info 启用/禁用预置子智能体
export const useSubagentToggleBuiltin = () =>
  useRequest<
    { data: { agentId: string; enabled: boolean } },
    { agentId: string; enabled: boolean }
  >(
    {
      url: NodeIPCServerUrl.SubagentToggleBuiltin,
      method: 'post',
    },
    { manual: true },
  );

// info 智能生成子智能体配置（AI 根据描述生成表单字段）
export interface SubagentGenerateParams {
  // info 用户需求描述
  description: string;
}

export interface SubagentGenerateResult {
  // info 显示名称
  name: string;
  // info 英文标识（纯 slug，无需 custom: 前缀）
  slug: string;
  // info 何时调用
  whenToCall: string;
  // info 系统提示词
  systemPrompt: string;
}

export interface SubagentGenerateResponse {
  success: boolean;
  result?: SubagentGenerateResult;
  error?: string;
}

export const useSubagentGenerate = () =>
  useRequest<
    { data: SubagentGenerateResponse },
    SubagentGenerateParams
  >(
    {
      url: NodeIPCServerUrl.SubagentGenerate,
      method: 'post',
    },
    { manual: true },
  );

// info 可用工具展示信息（从后端 getBaseTools 获取）
export interface AvailableToolItem {
  // info 工具名称（如 readFile）
  name: string;
  // info 工具描述
  description: string;
}

// info 获取可用工具列表（自动拉取，用于表单工具白名单选择）
export const useSubagentAvailableTools = () =>
  useRequest<{ data: { tools: AvailableToolItem[] } }>(
    {
      url: NodeIPCServerUrl.SubagentAvailableTools,
      method: 'post',
    },
    { manual: false },
  );

// info 更新预置子智能体配置（builtinOverride 覆盖层）
export function useSubagentUpdateBuiltin() {
  const [, run] = useRequest<AgentConfig, { agentId: string; patch: Partial<AgentConfig> }>({
    url: NodeIPCServerUrl.SubagentUpdateBuiltin,
    method: 'post',
  }, { manual: true });

  return useCallback(
    async (agentId: string, patch: Partial<AgentConfig>): Promise<AgentConfig> => {
      const result = await run({ data: { agentId, patch } });
      // 请求被取消（组件卸载/重复调用）时无返回数据
      return result?.data;
    },
    [run],
  );
}

// info 主 Agent 展示信息（只读，不可编辑/不可作为子智能体调用）
export interface FeatureAgentItem {
  // info 唯一标识
  id: string;
  // info 显示名称
  name: string;
  // info 功能描述
  description: string;
  // info 头像 emoji
  avatar: string;
  // info Feature 类型标识
  featureType: string;
  // info 当前状态
  status: string;
}

// info 主 Agent 列表响应
export interface FeatureAgentListResponse {
  agents: FeatureAgentItem[];
}

// info 列出主 Agent（只读，自动拉取）
export const useFeatureAgentList = () =>
  useRequest<FeatureAgentListResponse>(
    {
      url: NodeIPCServerUrl.FeatureAgentList,
      method: 'post',
    },
    { manual: false },
  );