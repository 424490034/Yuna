import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';
import type {
  SubagentRuntimeInfo,
  SubagentListResponse,
  SubagentActionResponse,
  SubagentStats,
  TerminateSubagentParams,
  SubagentGraphData,
} from '../types/subagent';

/* 获取活跃子智能体列表 */
export const useSubagentList = () =>
  useRequest<SubagentListResponse>({
    url: NodeIPCServerUrl.OpenClawSubagentsList,
    method: 'get',
  });

/* 获取子智能体统计信息 */
export const useSubagentStats = () =>
  useRequest<{ success: boolean; error?: string; stats?: SubagentStats }>({
    url: NodeIPCServerUrl.OpenClawSubagentsStats,
    method: 'get',
  });

/* 终止子智能体 */
export const useSubagentTerminate = () =>
  useRequest<SubagentActionResponse, TerminateSubagentParams>(
    {
      url: NodeIPCServerUrl.OpenClawSubagentsTerminate,
      method: 'post',
    },
    { manual: true },
  );

/* 终止所有子智能体 */
export const useSubagentTerminateAll = () =>
  useRequest<SubagentActionResponse, { agentId?: string }>(
    {
      url: NodeIPCServerUrl.OpenClawSubagentsTerminateAll,
      method: 'post',
    },
    { manual: true },
  );

/* 获取子智能体关系图数据 */
export const useSubagentGraph = () =>
  useRequest<{ success: boolean; error?: string; graph?: SubagentGraphData }>({
    url: NodeIPCServerUrl.OpenClawSubagentsGraph,
    method: 'get',
  });

/* 获取单个子智能体详情 */
export const useSubagentDetail = (runId: string) =>
  useRequest<{ success: boolean; error?: string; subagent?: SubagentRuntimeInfo }, { runId: string }>({
    url: NodeIPCServerUrl.OpenClawSubagentsDetail,
    method: 'post',
    data: { runId },
  });

/* 引导子智能体 */
export const useSubagentSteer = () =>
  useRequest<SubagentActionResponse, { runId: string; message: string }>(
    {
      url: NodeIPCServerUrl.OpenClawSubagentsSteer,
      method: 'post',
    },
    { manual: true },
  );
