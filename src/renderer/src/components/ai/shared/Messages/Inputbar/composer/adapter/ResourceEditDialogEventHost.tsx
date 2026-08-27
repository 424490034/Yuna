// info 资源编辑对话框事件宿主
// info 监听 AgentComposer 发出的 resource:edit-dialog 事件，承载 Agent 编辑弹窗

import React, { useCallback, useEffect, useMemo, useState } from 'react';
// info 主题化反馈实例（message 跟随局部主题）
import { useAiSharedStatic } from '../../../../../providers/useAiSharedStatic';
import { EventEmitter } from './EventEmitter';
import { useRequest } from '../../../../../../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../../../../../../consts/request';
import {
  useSubagentUpdate,
  useSubagentUpdateBuiltin,
} from '../../../../../../../apis/aiRuntime/subagent';
import type {
  AgentConfig,
  CreateCustomSubagentParams,
  SubagentListResponse,
  UpdateCustomAgentParams,
} from '../../../../../../../../../main/utils/aiRuntime/agents/subagents/types';

// info 资源编辑对话框目标（与 AgentComposer 的 openResourceEditDialog 载荷一致）
interface ResourceEditDialogTarget {
  // info 资源类型（当前支持 agent）
  kind: string;
  // info 资源 ID
  id: string;
  // info 初始 Tab（如 tools.skills 定位到工具 Tab）
  initialTab?: string;
}

// info 懒加载 Agent 编辑弹窗（保持 composer 首屏包体积，仅在收到请求后加载）
const AgentFormModalLazy = React.lazy(async () => {
  const module =
    await import('../../../../../../../features/ai/pages/AgentManager/components/AgentFormModal');
  return { default: module.AgentFormModal };
});

// info 资源编辑对话框事件宿主
// info 渲染空节点，直到收到 resource:edit-dialog 请求才挂载 Agent 编辑弹窗
export function ResourceEditDialogEventHost(): React.ReactElement | null {
  const [target, setTarget] = useState<ResourceEditDialogTarget | null>(null);
  // info 主题化消息提示实例（跟随局部主题）
  const { message } = useAiSharedStatic();

  // info 按需拉取子智能体列表（仅收到请求时触发，避免常驻请求）
  const [listResult, listRun] = useRequest<SubagentListResponse>(
    {
      url: NodeIPCServerUrl.SubagentList,
      method: 'post',
    },
    { manual: true },
  );
  // info 更新自定义子智能体
  const [, updateAgent] = useSubagentUpdate();
  // info 更新预置子智能体
  const updateBuiltinAgent = useSubagentUpdateBuiltin();

  // info 订阅资源编辑请求事件
  useEffect(() => {
    return EventEmitter.on('resource:edit-dialog', (payload) => {
      const next = payload as ResourceEditDialogTarget | null | undefined;
      if (!next || next.kind !== 'agent' || !next.id) return;
      setTarget(next);
    });
  }, []);

  // info 收到目标后按需拉取列表，定位目标 Agent
  useEffect(() => {
    if (!target) return;
    void listRun();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  // info 从列表结果中匹配目标 Agent（列表加载中返回 undefined，弹窗仍可打开，数据就绪后表单回填）
  const editAgent = useMemo<AgentConfig | undefined>(() => {
    if (!target) return undefined;
    const agents = listResult?.data?.agents;
    if (!agents) return undefined;
    return agents.find((agent) => agent.id === target.id);
  }, [listResult?.data, target]);

  // info 关闭弹窗
  const handleClose = useCallback(() => {
    setTarget(null);
  }, []);

  // info 保存修改（内置 Agent 走专用覆盖端点，自定义 Agent 走通用更新端点）
  const handleSubmit = useCallback(
    async (values: CreateCustomSubagentParams, agentId?: string) => {
      if (!agentId) return;
      if (agentId.startsWith('builtin:')) {
        await updateBuiltinAgent(
          agentId,
          values as unknown as Partial<AgentConfig>,
        );
      } else {
        await updateAgent({
          data: {
            agentId,
            patch: values as unknown as UpdateCustomAgentParams['patch'],
          },
        });
      }
      message.success('更新成功');
      setTarget(null);
    },
    [updateAgent, updateBuiltinAgent, message],
  );

  // info 无请求时渲染空节点；收到请求后加载并挂载编辑弹窗
  if (!target) return null;

  return (
    <React.Suspense fallback={null}>
      <AgentFormModalLazy
        open
        editAgent={editAgent}
        initialTab={target.initialTab}
        onClose={handleClose}
        onSubmit={handleSubmit}
      />
    </React.Suspense>
  );
}
