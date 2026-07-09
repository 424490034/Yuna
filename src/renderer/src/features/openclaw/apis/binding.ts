import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';
import type {
  BindingListResponse,
  BindingActionResponse,
  CreateBindingParams,
  UpdateBindingParams,
  BindingGraphData,
  BindingTestParams,
  BindingTestResult,
  BindingStats,
  ChannelInfo,
} from '../types/binding';

/* 获取所有绑定规则 */
export const useBindingList = () =>
  useRequest<BindingListResponse>({
    url: NodeIPCServerUrl.OpenClawBindingsList,
    method: 'get',
  });

/* 获取绑定规则详情 */
export const useBindingDetail = (id: string) =>
  useRequest<BindingActionResponse, { id: string }>({
    url: NodeIPCServerUrl.OpenClawBindingsDetail,
    method: 'post',
    data: { id },
  });

/* 创建绑定规则 */
export const useBindingCreate = () =>
  useRequest<BindingActionResponse, CreateBindingParams>(
    {
      url: NodeIPCServerUrl.OpenClawBindingsCreate,
      method: 'post',
    },
    { manual: true },
  );

/* 更新绑定规则 */
export const useBindingUpdate = () =>
  useRequest<BindingActionResponse, UpdateBindingParams>(
    {
      url: NodeIPCServerUrl.OpenClawBindingsEdit,
      method: 'post',
    },
    { manual: true },
  );

/* 删除绑定规则 */
export const useBindingDelete = () =>
  useRequest<BindingActionResponse, { id: string }>(
    {
      url: NodeIPCServerUrl.OpenClawBindingsDel,
      method: 'post',
    },
    { manual: true },
  );

/* 切换绑定规则启用状态 */
export const useBindingToggle = () =>
  useRequest<BindingActionResponse, { id: string; enabled: boolean }>(
    {
      url: NodeIPCServerUrl.OpenClawBindingsToggle,
      method: 'post',
    },
    { manual: true },
  );

/* 获取路由可视化图数据 */
export const useBindingGraph = () =>
  useRequest<{ success: boolean; error?: string; graph?: BindingGraphData }>({
    url: NodeIPCServerUrl.OpenClawBindingsGraph,
    method: 'get',
  });

/* 测试路由匹配 */
export const useBindingTest = () =>
  useRequest<
    { success: boolean; error?: string; result?: BindingTestResult },
    BindingTestParams
  >(
    {
      url: NodeIPCServerUrl.OpenClawBindingsTest,
      method: 'post',
    },
    { manual: true },
  );

/* 获取路由统计信息 */
export const useBindingStats = () =>
  useRequest<{ success: boolean; error?: string; stats?: BindingStats }>({
    url: NodeIPCServerUrl.OpenClawBindingsStats,
    method: 'get',
  });

/* 获取渠道信息列表 */
export const useBindingChannels = () =>
  useRequest<{ success: boolean; error?: string; channels?: ChannelInfo[] }>({
    url: NodeIPCServerUrl.OpenClawBindingsChannels,
    method: 'get',
  });

/* 批量更新绑定规则优先级 */
export const useBindingPriorities = () =>
  useRequest<
    BindingActionResponse,
    { priorities: Array<{ id: string; priority: number }> }
  >(
    {
      url: NodeIPCServerUrl.OpenClawBindingsPriorities,
      method: 'post',
    },
    { manual: true },
  );
