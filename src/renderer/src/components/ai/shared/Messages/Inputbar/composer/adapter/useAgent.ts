// info Agent 配置读取 hook（双体系适配）
// info 支持两类 aiRuntime Agent：
// info 1. featureType 内置 Agent（edge/app/terminal/desktop/wallpaper/system）— 走 featureAgent 体系
// info 2. 自定义/预置子智能体（custom:xxx / builtin:xxx）— 走 subagent 体系
// info 统一归一化输出 configuration.permission_mode，屏蔽底层体系差异

import { useEffect, useMemo, useState } from 'react';
import { NodeIPCServerUrl } from '../../../../../../../consts/request';
import { useRequest } from '../../../../../../../hooks/useRequest';

// info 内置 featureType 白名单（与主进程 featureAgent list 对齐）
const FEATURE_TYPES = new Set([
  'edge',
  'app',
  'terminal',
  'desktop',
  'wallpaper',
  'system',
]);

// info 判断 agentId 是否属于 featureType 内置体系
export function isFeatureTypeAgent(agentId: string | null | undefined): boolean {
  if (!agentId) return false;
  return FEATURE_TYPES.has(agentId);
}

// info 统一 Agent 配置结构（屏蔽 subagent 顶层 permissionMode 与 featureAgent configuration.claude_permission_mode 差异）
export interface AgentConfig {
  // info 唯一标识
  id: string;
  // info 显示名称
  name: string;
  // info Agent 体系来源（feature / subagent）
  source?: string;
  // info 统一权限模式入口（归一化自不同体系）
  configuration?: {
    // info 权限模式（5 档：default/acceptEdits/bypassPermissions/plan/auto）
    permission_mode?: string;
    // info 兼容字段（featureAgent 体系原字段）
    claude_permission_mode?: string;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

// info featureAgent 读取响应
interface FeatureAgentConfigResponse {
  success?: boolean;
  agent?: AgentConfig;
  error?: string;
}

// info subagent 列表响应
interface SubagentListResponse {
  agents?: Array<Record<string, unknown>>;
  builtinStates?: Record<string, boolean>;
}

// info 统一 Agent 配置 hook
export function useAgent(agentId: string | null): {
  agent: AgentConfig | null;
  isLoading: boolean;
} {
  const [agent, setAgent] = useState<AgentConfig | null>(null);
  const isFeature = isFeatureTypeAgent(agentId);

  // info featureAgent 体系：读取单条配置
  const [featureRes, runFeature] = useRequest<
    FeatureAgentConfigResponse,
    { agentId: string }
  >(
    { url: NodeIPCServerUrl.FeatureAgentGetConfig, method: 'post' },
    { manual: true },
  );

  // info subagent 体系：读取全量列表后按 id 过滤
  const [subRes, runSub] = useRequest<SubagentListResponse>(
    { url: NodeIPCServerUrl.SubagentList, method: 'post' },
    { manual: true },
  );

  useEffect(() => {
    if (!agentId) {
      setAgent(null);
      return;
    }
    let cancelled = false;

    if (isFeature) {
      runFeature({ data: { agentId } })
        .then((axiosRes) => {
          if (cancelled) return;
          const fetched = axiosRes?.data?.agent;
          if (fetched) {
            setAgent(normalizeAgentConfig(fetched));
          } else {
            setAgent(null);
          }
        })
        .catch(() => {
          if (!cancelled) setAgent(null);
        });
    } else {
      runSub()
        .then((axiosRes) => {
          if (cancelled) return;
          const agents = axiosRes?.data?.agents ?? [];
          const match = agents.find((a) => a.id === agentId);
          if (match) {
            setAgent(normalizeAgentConfig(match as unknown as AgentConfig));
          } else {
            setAgent(null);
          }
        })
        .catch(() => {
          if (!cancelled) setAgent(null);
        });
    }

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentId, isFeature]);

  // info 统一 loading 状态（按体系取对应请求状态）
  const isLoading = useMemo(() => {
    if (!agentId) return false;
    return isFeature
      ? (featureRes?.loading ?? false)
      : (subRes?.loading ?? false);
  }, [agentId, isFeature, featureRes?.loading, subRes?.loading]);

  return { agent, isLoading };
}

// info 归一化 Agent 配置：将各体系的权限模式字段统一到 configuration.permission_mode
function normalizeAgentConfig(config: AgentConfig): AgentConfig {
  if (!config) return config;

  // info featureAgent 体系：configuration.claude_permission_mode 已存在
  // info subagent 体系：顶层 permissionMode 需映射到 configuration.permission_mode
  const rawConfiguration = (config.configuration ?? {}) as Record<
    string,
    unknown
  >;
  const subPermissionMode =
    typeof config.permissionMode === 'string'
      ? (config.permissionMode as string)
      : undefined;
  // info 收窄 unknown 字段为 string（非字符串视为缺失）
  const toModeString = (value: unknown): string | undefined =>
    typeof value === 'string' ? value : undefined;
  const rawPermissionMode = toModeString(rawConfiguration.permission_mode);
  const rawClaudePermissionMode = toModeString(
    rawConfiguration.claude_permission_mode,
  );

  return {
    ...config,
    configuration: {
      ...rawConfiguration,
      permission_mode:
        rawPermissionMode ?? rawClaudePermissionMode ?? subPermissionMode,
      claude_permission_mode: rawClaudePermissionMode ?? subPermissionMode,
    },
  };
}
