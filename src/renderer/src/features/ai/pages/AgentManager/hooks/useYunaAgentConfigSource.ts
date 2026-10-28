// info yuna 子智能体数据源 Hook：列表/新增/编辑/删除/内置启停全部走 settings.agent.subagents
// info 这是 AgentManager 的唯一配置源；旧 /ai/subagent/* 仅保留智能生成与可用工具两个兼容入口
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CreateCustomAgentParams } from '../../../../../../../main/utils/aiRuntime/agents/subagents/types';
import type { RuntimeSubagentDefinition } from '../../../../../../../main/utils/aiRuntime/ide/subagents/subagentProfileCore';
import {
  buildYunaSubagent,
  toYunaAgentConfig,
  withSubagentEnabled,
} from '../utils/yunaAgentConfigAdapter';
import type { YunaAgentConfig } from '../utils/yunaAgentConfigAdapter';
import {
  fetchYunaSubagents,
  resolveYunaAgentShell,
  saveYunaSubagents,
} from '../utils/yunaAgentSettingsClient';

// info 数据源 Hook 输出
export interface YunaAgentConfigSource {
  // info 页面配置列表（已映射 runtime 扩展字段）
  agents: YunaAgentConfig[];
  // info 列表加载态
  loading: boolean;
  // info 列表失败原因
  error: Error | null;
  // info yuna 为空（提示旧数据不会自动迁移）
  legacyEmpty: boolean;
  // info 重新读取设置
  refresh: () => Promise<void>;
  // info 新增自定义子智能体
  createAgent: (params: CreateCustomAgentParams) => Promise<void>;
  // info 更新子智能体（内置/自定义统一写回 yuna）
  updateAgent: (agentId: string, params: CreateCustomAgentParams) => Promise<void>;
  // info 删除自定义子智能体
  removeAgent: (agentId: string) => Promise<void>;
  // info 启用/禁用子智能体（内置启停）
  setEnabled: (agentId: string, enabled: boolean) => Promise<void>;
}

// info yuna 子智能体数据源 Hook
export function useYunaAgentConfigSource(): YunaAgentConfigSource {
  // info 原始 yuna 定义与列表状态
  const [rawAgents, setRawAgents] = useState<RuntimeSubagentDefinition[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  // info 原始定义 ref：连续操作时读取最新列表
  const rawAgentsRef = useRef(rawAgents);
  rawAgentsRef.current = rawAgents;
  // info 请求序号：丢弃卸载/重入前的过期响应
  const seqRef = useRef(0);

  // info 读取 settings.agent.subagents
  const refresh = useCallback(async (): Promise<void> => {
    const seq = ++seqRef.current;
    setLoading(true);
    setError(null);
    const shell = resolveYunaAgentShell();
    if (!shell) {
      setRawAgents([]);
      setError(new Error('yuna 壳不可用'));
      setLoading(false);
      return;
    }
    const list = await fetchYunaSubagents(shell);
    if (seq !== seqRef.current) {
      return;
    }
    if (list === null) {
      setRawAgents([]);
      setError(new Error('Agent 列表加载失败'));
    } else {
      setRawAgents(list);
    }
    setLoading(false);
  }, []);

  // info 首次挂载读取
  useEffect(() => {
    void refresh();
  }, [refresh]);

  // info 整体写回设置并同步本地列表（失败抛错，调用方负责提示）
  const persist = useCallback(async (next: RuntimeSubagentDefinition[]): Promise<void> => {
    const shell = resolveYunaAgentShell();
    if (!shell) {
      throw new Error('yuna 壳不可用');
    }
    const result = await saveYunaSubagents(shell, next);
    if (!result.ok) {
      throw new Error(result.error ?? '保存失败');
    }
    setRawAgents(next);
  }, []);

  // info 新增（slug 冲突在 UI 层由表单校验，此处按 id 兜底拒绝重复）
  const createAgent = useCallback(
    async (params: CreateCustomAgentParams): Promise<void> => {
      const current = rawAgentsRef.current;
      const entry = buildYunaSubagent(params);
      if (current.some((item) => item.id === entry.id)) {
        throw new Error('英文标识已存在');
      }
      await persist([...current, entry]);
    },
    [persist],
  );

  // info 更新（保留 id/enabled/tools 等未在表单暴露的字段）
  const updateAgent = useCallback(
    async (agentId: string, params: CreateCustomAgentParams): Promise<void> => {
      const current = rawAgentsRef.current;
      const index = current.findIndex((item) => item.id === agentId);
      if (index < 0) {
        throw new Error('子智能体不存在');
      }
      const next = current.map((item, itemIndex) =>
        itemIndex === index ? buildYunaSubagent(params, item) : item,
      );
      await persist(next);
    },
    [persist],
  );

  // info 删除（内置不可删除）
  const removeAgent = useCallback(
    async (agentId: string): Promise<void> => {
      const target = rawAgentsRef.current.find((item) => item.id === agentId);
      if (!target) {
        throw new Error('子智能体不存在');
      }
      if (target.id.startsWith('builtin:')) {
        throw new Error('内置子智能体不可删除');
      }
      await persist(rawAgentsRef.current.filter((item) => item.id !== agentId));
    },
    [persist],
  );

  // info 启用/禁用（内置启停直接写 yuna enabled）
  const setEnabled = useCallback(
    async (agentId: string, enabled: boolean): Promise<void> => {
      const current = rawAgentsRef.current;
      if (!current.some((item) => item.id === agentId)) {
        throw new Error('子智能体不存在');
      }
      await persist(
        current.map((item) => (item.id === agentId ? withSubagentEnabled(item, enabled) : item)),
      );
    },
    [persist],
  );

  // info 页面配置映射（避免渲染路径重复转换）
  const agents = useMemo(() => rawAgents.map(toYunaAgentConfig), [rawAgents]);

  return {
    agents,
    loading,
    error,
    legacyEmpty: !loading && error === null && agents.length === 0,
    refresh,
    createAgent,
    updateAgent,
    removeAgent,
    setEnabled,
  };
}
