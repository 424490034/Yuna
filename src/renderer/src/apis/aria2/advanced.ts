import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

// 从后端导入类型定义
import type { AdvancedInfoResponse } from '../../../../main/utils/nodeServer/server/aria2/advanced/getInfo';
import type { RevealRpcSecretResponse } from '../../../../main/utils/nodeServer/server/aria2/advanced/revealRpcSecret';
import type { ResetRpcSecretResponse } from '../../../../main/utils/nodeServer/server/aria2/advanced/resetRpcSecret';
import type {
  SaveEnginePersistenceRequest,
  SaveEnginePersistenceResponse,
} from '../../../../main/utils/nodeServer/server/aria2/advanced/saveEnginePersistence';

export type {
  AdvancedInfoResponse,
  RevealRpcSecretResponse,
  ResetRpcSecretResponse,
  SaveEnginePersistenceRequest,
  SaveEnginePersistenceResponse,
};

// 读取高级设置信息
export const useGetAdvancedInfo = (manual = false) =>
  useRequest<AdvancedInfoResponse, null>(
    {
      url: NodeIPCServerUrl.Aria2GetAdvancedInfo,
      method: 'post',
    },
    { manual },
  );

// 查看 RPC 密钥明文
export const useRevealRpcSecret = () =>
  useRequest<RevealRpcSecretResponse, null>(
    {
      url: NodeIPCServerUrl.Aria2RevealRpcSecret,
      method: 'post',
    },
    { manual: true },
  );

// 重置 RPC 密钥
export const useResetRpcSecret = () =>
  useRequest<ResetRpcSecretResponse, null>(
    {
      url: NodeIPCServerUrl.Aria2ResetRpcSecret,
      method: 'post',
    },
    { manual: true },
  );

// 保存引擎持久化与历史保留设置
export const useSaveEnginePersistence = () =>
  useRequest<SaveEnginePersistenceResponse, SaveEnginePersistenceRequest>(
    {
      url: NodeIPCServerUrl.Aria2SaveEnginePersistence,
      method: 'post',
      data: { enabled: true, historyLimit: -1 },
    },
    { manual: true },
  );
