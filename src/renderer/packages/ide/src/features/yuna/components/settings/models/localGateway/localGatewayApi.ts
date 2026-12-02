// info 本地模型网关 nodeServer 请求 hooks

import { NodeIPCServerUrl } from '../../../../../../consts/request';
import { useRequest } from '../../../../../../hooks/useRequest';
import type {
  LocalModelGatewayCreateInput,
  LocalModelGatewayListPayload,
  LocalModelGatewayUpdateInput,
  LocalModelGatewayView,
} from '../../../../../../../../../../shared/ide/localModelGateway';

// info 统一响应信封
export interface LocalModelGatewayEnvelope<T> {
  success: boolean;
  data?: T;
  error?: string;
}

// info 网关 id 入参
export interface LocalModelGatewayIdInput {
  id: string;
}

// info 列表请求
export const useLocalModelGatewayList = () =>
  useRequest<LocalModelGatewayEnvelope<LocalModelGatewayListPayload>, Record<string, never>>(
    { url: NodeIPCServerUrl.LocalModelGatewayList, method: 'post' },
    { manual: true },
  );

// info 创建请求
export const useLocalModelGatewayCreate = () =>
  useRequest<LocalModelGatewayEnvelope<LocalModelGatewayView>, LocalModelGatewayCreateInput>(
    { url: NodeIPCServerUrl.LocalModelGatewayCreate, method: 'post' },
    { manual: true },
  );

// info 更新请求
export const useLocalModelGatewayUpdate = () =>
  useRequest<LocalModelGatewayEnvelope<LocalModelGatewayView>, LocalModelGatewayUpdateInput>(
    { url: NodeIPCServerUrl.LocalModelGatewayUpdate, method: 'post' },
    { manual: true },
  );

// info 删除请求
export const useLocalModelGatewayRemove = () =>
  useRequest<LocalModelGatewayEnvelope<LocalModelGatewayListPayload>, LocalModelGatewayIdInput>(
    { url: NodeIPCServerUrl.LocalModelGatewayRemove, method: 'post' },
    { manual: true },
  );

// info 启动请求
export const useLocalModelGatewayStart = () =>
  useRequest<LocalModelGatewayEnvelope<LocalModelGatewayListPayload>, LocalModelGatewayIdInput>(
    { url: NodeIPCServerUrl.LocalModelGatewayStart, method: 'post' },
    { manual: true },
  );

// info 停止请求
export const useLocalModelGatewayStop = () =>
  useRequest<LocalModelGatewayEnvelope<LocalModelGatewayListPayload>, LocalModelGatewayIdInput>(
    { url: NodeIPCServerUrl.LocalModelGatewayStop, method: 'post' },
    { manual: true },
  );
