// info 本地模型网关 nodeServer 请求 hooks

import { NodeIPCServerUrl } from '../../../../vendor/renderer/packages/ide/src/consts/request';
import { useRequest } from '../../../../vendor/renderer/packages/ide/src/hooks/useRequest';
import type {
  LocalModelGatewayCreateInput,
  LocalModelGatewayListPayload,
  LocalModelGatewayResetProviderInput,
  LocalModelGatewayUpdateInput,
  LocalModelGatewayView,
} from '../../../../vendor/shared/ide/localModelGateway';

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

// info 列表请求（includeReadonly 控制是否扫描编码 CLI 只读条目）
export const useLocalModelGatewayList = () =>
  useRequest<
    LocalModelGatewayEnvelope<LocalModelGatewayListPayload>,
    { includeReadonly?: boolean }
  >({ url: NodeIPCServerUrl.LocalModelGatewayList, method: 'post' }, { manual: true });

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

// info 手动恢复供应商请求
export const useLocalModelGatewayResetProvider = () =>
  useRequest<
    LocalModelGatewayEnvelope<LocalModelGatewayListPayload>,
    LocalModelGatewayResetProviderInput
  >(
    { url: NodeIPCServerUrl.LocalModelGatewayResetProvider, method: 'post' },
    { manual: true },
  );
