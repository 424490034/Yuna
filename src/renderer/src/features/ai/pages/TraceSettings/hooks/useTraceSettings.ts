// info Trace 设置 Hook
// info 通过 nodeServer API 读取全局配置，调用 trace 更新接口切换 OTel 链路追踪开关
import { useCallback, useMemo } from 'react';
import { useRequest } from '../../../../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../../../../consts/request';
import { useUpdateGlobalTrace } from '../../../../../apis/systemGlobal/trace';
import type { ElectronControlType } from '../../../../../../../main/utils/nodeServer/types/electron/control';

// info 全局配置响应类型（复用主进程 ElectronControlType）
type SystemGlobalResponse = ElectronControlType;

// info Trace 设置 Hook
// info 返回当前 trace 启用状态、加载状态、切换函数
export function useTraceSettings() {
  // info 查询全局配置（进入页面自动加载）
  const [queryResult, queryFetch] = useRequest<SystemGlobalResponse>(
    { url: NodeIPCServerUrl.SystemGlobalQuery, method: 'post' },
    { manual: false },
  );

  // info 更新 trace 开关（manual 触发）
  const [, updateTraceFetch] = useUpdateGlobalTrace();

  const data = queryResult?.data;

  // info 首次启动 store 未初始化时 isTraceEnabled 运行时为 undefined，fallback 为 false
  const isTraceEnabled = useMemo(
    () => data?.isTraceEnabled ?? false,
    [data?.isTraceEnabled],
  );

  // info 切换 trace 开关 — 更新后端偏好并即时激活/停用 tracer，然后刷新查询
  const toggleTrace = useCallback(
    async (enabled: boolean) => {
      await updateTraceFetch({ data: { isTraceEnabled: enabled } });
      queryFetch();
    },
    [updateTraceFetch, queryFetch],
  );

  return {
    isTraceEnabled,
    loading: queryResult?.loading ?? false,
    toggleTrace,
  };
}
