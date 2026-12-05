// info 本地模型网关 nodeServer 处理器：列表 / 增删改 / 启停 / 恢复供应商

import {
  isLocalModelGatewayProtocol,
  normalizeLocalModelGatewayFailover,
  normalizeLocalModelGatewayMode,
  normalizeLocalModelGatewayProviders,
  type LocalModelGatewayCreateInput,
  type LocalModelGatewayListPayload,
  type LocalModelGatewayProviderBinding,
  type LocalModelGatewayReadonlyView,
  type LocalModelGatewayResetProviderInput,
  type LocalModelGatewayUpdateInput,
} from '../../../../../shared/ide/localModelGateway';
import type { CodeCliToolState } from '../../../../../shared/types/codeCli';
import { peekApiGatewayRuntime } from '../../../aiRuntime/gateway/runtimeResolver';
import { localModelGatewayRegistry } from '../../../aiRuntime/gateway/localGateway/LocalModelGatewayRegistry';
import { buildLocalGatewayReadonlyViews } from '../../../aiRuntime/gateway/localGateway/localGatewayReadonly';
import { resolveConfiguredGatewayRuntime } from '../../../aiRuntime/gateway/localGateway/localGatewayConfiguredRuntime';
import { BinaryPreferenceStore } from '../../store/ai/binaryPreference';
import { resolveProviderConfig } from './codeCli/runtime';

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

// info 构造编码 CLI 本地 API 网关只读条目
async function buildReadonlyGateways(): Promise<LocalModelGatewayReadonlyView[]> {
  let states: Record<string, CodeCliToolState>;
  try {
    states = await BinaryPreferenceStore.getToolStates();
  } catch {
    return [];
  }
  // info 全局网关运行时（只读，不主动启动；解析失败不阻塞列表）
  let runtime = {
    baseUrl: 'http://127.0.0.1:23333',
    apiKey: '',
    running: false,
  };
  try {
    runtime = await peekApiGatewayRuntime();
  } catch {
    // info 运行时不可用时按未启动展示
  }
  return buildLocalGatewayReadonlyViews({
    states,
    baseUrl: runtime.baseUrl,
    apiKey: runtime.apiKey,
    running: runtime.running,
    resolveProviderLabel: async (providerId) => {
      const resolved = await resolveProviderConfig(providerId);
      return resolved?.providerName ?? providerId;
    },
    // info 已配置网关：只读展示不要求运行中（未运行也展示配置与地址）
    resolveConfiguredGateway: (gatewayId, modelId) =>
      resolveConfiguredGatewayRuntime(gatewayId, modelId, {
        requireRunning: false,
      }),
  });
}

// info 列表载荷（可编辑网关 + 按需编码 CLI 只读条目）
async function buildListPayload(
  includeReadonly = false,
): Promise<LocalModelGatewayListPayload> {
  return {
    ...localModelGatewayRegistry.list(),
    readonlyGateways: includeReadonly ? await buildReadonlyGateways() : [],
  };
}

// info 列出网关与网卡（includeReadonly 为 true 时才扫描编码 CLI 配置）
export async function localModelGatewayListHandler(
  context?: LocalModelGatewayRequest<{ includeReadonly?: boolean }>,
): Promise<
  | { success: true; data: LocalModelGatewayListPayload }
  | { success: false; error: string }
> {
  try {
    const includeReadonly = context?.requestBody?.body?.includeReadonly === true;
    return ok(await buildListPayload(includeReadonly));
  } catch (error) {
    return fail(error);
  }
}

// info 归一化展示地址
function normalizeVisibleHosts(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const hosts = new Set<string>();
  for (const item of value) {
    if (typeof item === 'string' && item.trim()) hosts.add(item.trim());
  }
  return [...hosts];
}

// info 校验供应商绑定（至少一个供应商且每个供应商至少一个模型）
function validateProviders(value: unknown): LocalModelGatewayProviderBinding[] {
  const providers = normalizeLocalModelGatewayProviders(value);
  if (providers.length === 0) {
    throw new Error('At least one provider model is required');
  }
  return providers;
}

// info 校验创建入参
function validateCreateInput(
  input: Partial<LocalModelGatewayCreateInput> | undefined,
): LocalModelGatewayCreateInput {
  if (!input || typeof input !== 'object') {
    throw new Error('Missing gateway input');
  }
  if (!isLocalModelGatewayProtocol(input.protocol)) {
    throw new Error('Invalid gateway protocol');
  }
  const providers = validateProviders(input.providers);
  return {
    name: typeof input.name === 'string' ? input.name : '',
    mode: normalizeLocalModelGatewayMode(input.mode, providers.length),
    providers,
    failover: normalizeLocalModelGatewayFailover(input.failover),
    protocol: input.protocol,
    lanEnabled: input.lanEnabled === true,
    visibleHosts: normalizeVisibleHosts(input.visibleHosts),
  };
}

// info 校验更新入参（仅归一化传入字段）
function validateUpdateInput(
  input: LocalModelGatewayUpdateInput | undefined,
): LocalModelGatewayUpdateInput {
  if (!input || typeof input.id !== 'string' || !input.id) {
    throw new Error('Missing gateway id');
  }
  const result: LocalModelGatewayUpdateInput = { id: input.id };
  if (input.name !== undefined) {
    if (typeof input.name !== 'string') throw new Error('Invalid gateway name');
    result.name = input.name;
  }
  if (input.providers !== undefined) {
    result.providers = validateProviders(input.providers);
  }
  if (input.failover !== undefined) {
    result.failover = normalizeLocalModelGatewayFailover(input.failover);
  }
  if (input.mode !== undefined) {
    if (input.mode !== 'single' && input.mode !== 'multi') {
      throw new Error('Invalid gateway mode');
    }
    result.mode = input.mode;
  }
  if (input.protocol !== undefined) {
    if (!isLocalModelGatewayProtocol(input.protocol)) {
      throw new Error('Invalid gateway protocol');
    }
    result.protocol = input.protocol;
  }
  if (input.lanEnabled !== undefined) {
    result.lanEnabled = input.lanEnabled === true;
  }
  if (input.visibleHosts !== undefined) {
    result.visibleHosts = normalizeVisibleHosts(input.visibleHosts);
  }
  return result;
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
    return ok(localModelGatewayRegistry.update(validateUpdateInput(requestBody.body)));
  } catch (error) {
    return fail(error);
  }
}

// info 删除网关
export async function localModelGatewayRemoveHandler({
  requestBody,
}: LocalModelGatewayRequest<{ id: string }>): Promise<
  | { success: true; data: LocalModelGatewayListPayload }
  | { success: false; error: string }
> {
  try {
    const id = requestBody.body?.id;
    if (typeof id !== 'string' || !id) throw new Error('Missing gateway id');
    await localModelGatewayRegistry.remove(id);
    return ok(await buildListPayload());
  } catch (error) {
    return fail(error);
  }
}

// info 启动网关
export async function localModelGatewayStartHandler({
  requestBody,
}: LocalModelGatewayRequest<{ id: string }>): Promise<
  | { success: true; data: LocalModelGatewayListPayload }
  | { success: false; error: string }
> {
  try {
    const id = requestBody.body?.id;
    if (typeof id !== 'string' || !id) throw new Error('Missing gateway id');
    await localModelGatewayRegistry.start(id);
    return ok(await buildListPayload());
  } catch (error) {
    return fail(error);
  }
}

// info 停止网关
export async function localModelGatewayStopHandler({
  requestBody,
}: LocalModelGatewayRequest<{ id: string }>): Promise<
  | { success: true; data: LocalModelGatewayListPayload }
  | { success: false; error: string }
> {
  try {
    const id = requestBody.body?.id;
    if (typeof id !== 'string' || !id) throw new Error('Missing gateway id');
    await localModelGatewayRegistry.stop(id);
    return ok(await buildListPayload());
  } catch (error) {
    return fail(error);
  }
}

// info 手动恢复供应商
export async function localModelGatewayResetProviderHandler({
  requestBody,
}: LocalModelGatewayRequest<LocalModelGatewayResetProviderInput>): Promise<
  | { success: true; data: LocalModelGatewayListPayload }
  | { success: false; error: string }
> {
  try {
    const id = requestBody.body?.id;
    const providerId = requestBody.body?.providerId;
    if (typeof id !== 'string' || !id) throw new Error('Missing gateway id');
    if (typeof providerId !== 'string' || !providerId) {
      throw new Error('Missing provider id');
    }
    localModelGatewayRegistry.resetProvider(id, providerId);
    return ok(await buildListPayload());
  } catch (error) {
    return fail(error);
  }
}
