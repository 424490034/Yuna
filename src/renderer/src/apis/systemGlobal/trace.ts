import {
  GetTraceDataRequest,
  GetTraceDataResponse,
} from '../../../../main/utils/nodeServer/server/systemGlobalControl/trace/getData';
import { CleanTraceDataResponse } from '../../../../main/utils/nodeServer/server/systemGlobalControl/trace/cleanLocalData';
import { UpdateTraceRequest } from '../../../../main/utils/nodeServer/server/systemGlobalControl/trace/update';
import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

// info 开启/关闭 OTel 链路追踪（生产构建也可启用，即时生效）
export const useUpdateGlobalTrace = () =>
  useRequest<void, UpdateTraceRequest>(
    {
      url: NodeIPCServerUrl.SystemGlobalUpdateTrace,
      method: 'post',
    },
    {
      manual: true,
    }
  );

// info 查询指定 topic/trace 下的所有 span 数据（供 trace viewer 轮询展示）
// info manual: true — 由调用方主动触发轮询，避免组件挂载立即拉取
export const useGetTraceData = () =>
  useRequest<GetTraceDataResponse, GetTraceDataRequest>(
    {
      url: NodeIPCServerUrl.SystemGlobalGetTraceData,
      method: 'post',
    },
    {
      manual: true,
    }
  );

// info 清空本地 trace 数据（内存 + 磁盘文件）
// info manual: true — 由调用方在用户确认后触发
export const useCleanTraceData = () =>
  useRequest<CleanTraceDataResponse, void>(
    {
      url: NodeIPCServerUrl.SystemGlobalCleanTraceData,
      method: 'post',
    },
    {
      manual: true,
    }
  );
