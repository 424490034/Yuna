// info 本地模型网关 nodeServer 处理器：列表 / 增删改 / 启停

import {
  isLocalModelGatewayProtocol,
  type LocalModelGatewayCreateInput,
  type LocalModelGatewayUpdateInput,
} from '../../../../../shared/ide/localModelGateway';
import { localModelGatewayRegistry } from '../../../aiRuntime/gateway/localGateway/LocalModelGatewayRegistry';

// info 请求体形状（express body）
interface LocalModelGatewayRequest<T> {
  requestBody: { body?: T };
}

// info 统一成功响应
function ok<T>(data: T): { success: true; data: T } {
  return { success: true, data };
}

// info 统一失败响应
function fail(error: unknown): { success: false; error: string } {
  return {
    success: false,
    error: error instanceof Error ? error.message : String(error),
  };
}

// info 列出网关与网卡
export async function localModelGatewayListHandler(): Promise<
  | { success: true; data: ReturnType<typeof localModelGatewayRegistry.list> }
  | { success: false; error: string }
> {
  try {
    return ok(localModelGatewayRegistry.list());
  } catch (error) {
    return fail(error);
  }
}

// info 校验创建入参
function validateCreateInput(
  input: Partial<LocalModelGatewayCreateInput> | undefined,
): LocalModelGatewayCreateInput {
  // info 必需字段缺失直接拒绝
  if (!input || typeof input !== 'object') {
    throw new Error('Missing gateway input');
  }
  const providerId =
    typeof input.providerId === 'string' ? input.providerId.trim() : '';
  const modelId = typeof input.modelId === 'string' ? input.modelId.trim() : '';
  if (!providerId || !modelId) {
    throw new Error('Provider and model are required');
  }
  if (!isLocalModelGatewayProtocol(input.protocol)) {
    throw new Error('Invalid gateway protocol');
  }
  return {
    name: typeof input.name === 'string' ? input.name : '',
    providerId,
    providerLabel:
      typeof input.providerLabel === 'string' && input.providerLabel
        ? input.providerLabel
        : providerId,
    modelId,
    modelLabel:
      typeof input.modelLabel === 'string' && input.modelLabel
        ? input.modelLabel
        : modelId,
    protocol: input.protocol,
    lanEnabled: input.lanEnabled === true,
    visibleHosts: Array.isArray(input.visibleHosts) ? input.visibleHosts : [],
  };
}

// info 创建网关
export async function localModelGatewayCreateHandler({
  requestBody,
}: LocalModelGatewayRequest<LocalModelGatewayCreateInput>): Promise<
  | { success: true; data: ReturnType<typeof localModelGatewayRegistry.create> }
  | { success: false; error: string }
> {
  try {
    const input = validateCreateInput(requestBody.body);
    return ok(localModelGatewayRegistry.create(input));
  } catch (error) {
    return fail(error);
  }
}

// info 更新网关
export async function localModelGatewayUpdateHandler({
  requestBody,
}: LocalModelGatewayRequest<LocalModelGatewayUpdateInput>): Promise<
  | { success: true; data: ReturnType<typeof localModelGatewayRegistry.update> }
  | { success: false; error: string }
> {
  try {
    const input = requestBody.body;
    if (!input || typeof input.id !== 'string' || !input.id) {
      throw new Error('Missing gateway id');
    }
    // info 协议字段一旦传入必须合法
    if (
      input.protocol !== undefined &&
      !isLocalModelGatewayProtocol(input.protocol)
    ) {
      throw new Error('Invalid gateway protocol');
    }
    // info 名称/供应商/模型字段一旦传入必须为非空字符串
    if (input.name !== undefined && typeof input.name !== 'string') {
      throw new Error('Invalid gateway name');
    }
    if (
      input.providerId !== undefined &&
      (typeof input.providerId !== 'string' || !input.providerId.trim())
    ) {
      throw new Error('Provider is required');
    }
    if (
      input.modelId !== undefined &&
      (typeof input.modelId !== 'string' || !input.modelId.trim())
    ) {
      throw new Error('Model is required');
    }
    return ok(localModelGatewayRegistry.update(input));
  } catch (error) {
    return fail(error);
  }
}

// info 删除网关
export async function localModelGatewayRemoveHandler({
  requestBody,
}: LocalModelGatewayRequest<{ id: string }>): Promise<
  | { success: true; data: ReturnType<typeof localModelGatewayRegistry.list> }
  | { success: false; error: string }
> {
  try {
    const id = requestBody.body?.id;
    if (typeof id !== 'string' || !id) {
      throw new Error('Missing gateway id');
    }
    await localModelGatewayRegistry.remove(id);
    return ok(localModelGatewayRegistry.list());
  } catch (error) {
    return fail(error);
  }
}

// info 启动网关
export async function localModelGatewayStartHandler({
  requestBody,
}: LocalModelGatewayRequest<{ id: string }>): Promise<
  | { success: true; data: ReturnType<typeof localModelGatewayRegistry.list> }
  | { success: false; error: string }
> {
  try {
    const id = requestBody.body?.id;
    if (typeof id !== 'string' || !id) {
      throw new Error('Missing gateway id');
    }
    await localModelGatewayRegistry.start(id);
    return ok(localModelGatewayRegistry.list());
  } catch (error) {
    return fail(error);
  }
}

// info 停止网关
export async function localModelGatewayStopHandler({
  requestBody,
}: LocalModelGatewayRequest<{ id: string }>): Promise<
  | { success: true; data: ReturnType<typeof localModelGatewayRegistry.list> }
  | { success: false; error: string }
> {
  try {
    const id = requestBody.body?.id;
    if (typeof id !== 'string' || !id) {
      throw new Error('Missing gateway id');
    }
    await localModelGatewayRegistry.stop(id);
    return ok(localModelGatewayRegistry.list());
  } catch (error) {
    return fail(error);
  }
}
