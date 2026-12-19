// info 编码 CLI 连接对账 handler（读盘 + expected 推导 + 纯函数比对）

import {
  getCliConfigTargets,
  isFileConfiguredCli,
  readCliGatewaySource,
  CLI_API_GATEWAY_PROVIDER_ID,
  CLI_OWN_LOGIN_PROVIDER_ID,
} from '../../../../../../shared/types/codeCli';
import type { CliConnectionAuditResult, CodeCliToolState } from '../../../../../../shared/types/codeCli';
import { readAllConfigFiles } from '../../../../aiRuntime/codeCli/configWriter';
import {
  formatApiHost,
  piBaseUrl,
  piApiName,
  withoutTrailingApiVersion,
} from '../../../../aiRuntime/codeCli/configRender';
import { BinaryPreferenceStore } from '../../../store/ai/binaryPreference';
import {
  resolveProviderConfig,
  stripModelProviderPrefix,
} from './runtime';
import {
  extractConnectionFromFiles,
  buildConnectionComparison,
} from './connectionAudit';
import { formatGatewayModelId } from '../../../../../../shared/utils/apiGateway';
import { resolveMinimaxApi } from '../../../../aiRuntime/codeCli/configBuilders/minimax';
import { resolveHermesApiMode } from '../../../../aiRuntime/codeCli/configBuilders/hermes';
import { resolveConfiguredGatewayRuntime } from '../../../../aiRuntime/gateway/localGateway/localGatewayConfiguredRuntime';

// info 判定网关配置记录里的底层供应商 id（config.gatewayProviderId 为字符串时有效）
function readGatewayProviderId(
  config: Record<string, unknown> | undefined,
): string | null {
  const value = config?.gatewayProviderId;
  return typeof value === 'string' && value ? value : null;
}

/**
 * 获取磁盘连接与面板所选连接的对账结果
 * 无当前供应商 / own-login / 网关配置缺底层供应商 / 非文件配置工具时返回 { matches: null }
 */
export async function getConnectionHandler({
  requestBody,
}: {
  requestBody: { body: { toolId: string } };
}): Promise<{ data: CliConnectionAuditResult }> {
  const { toolId } = requestBody.body;
  if (!toolId || !isFileConfiguredCli(toolId)) return { data: { matches: null } };

  const configs = await BinaryPreferenceStore.getToolStates();
  const state = configs[toolId];
  const currentProviderId = state?.current ?? null;
  if (!currentProviderId || currentProviderId === CLI_OWN_LOGIN_PROVIDER_ID) {
    return { data: { matches: null } };
  }
  // info 判空后的面板所选供应商 id（网关模式下作为 store modelId 条目键）
  const selectedProviderId: string = currentProviderId;

  // info 网关模式：expected model 合成地址格式（gemini 协议追加哨兵）；网关配置缺底层供应商时无对账意义
  const gateway = currentProviderId === CLI_API_GATEWAY_PROVIDER_ID;
  if (gateway) {
    // info 网关记录（来源标记决定对账口径）
    const gatewayConfig =
      state?.providers?.[CLI_API_GATEWAY_PROVIDER_ID]?.config;
    // info 已配置网关：按裸模型名对账，baseUrl 随网关端口动态变化不参与比对
    if (readCliGatewaySource(gatewayConfig) === 'configured') {
      const gatewayId =
        typeof gatewayConfig?.gatewayId === 'string'
          ? gatewayConfig.gatewayId
          : null;
      const gatewayModelId =
        typeof gatewayConfig?.gatewayModelId === 'string'
          ? gatewayConfig.gatewayModelId
          : null;
      if (!gatewayId || !gatewayModelId) return { data: { matches: null } };
      // info 锁定供应商 id（配置时选定的「模型 · 供应商」组合，缺省按网关优先级挑选）
      const gatewayModelProviderId =
        typeof gatewayConfig?.gatewayModelProviderId === 'string'
          ? gatewayConfig.gatewayModelProviderId
          : null;
      const targets = getCliConfigTargets(toolId);
      const files = await readAllConfigFiles(targets);
      const onDisk = extractConnectionFromFiles(toolId, files);
      // info 已配置网关端口可能变化：按当前运行时地址对账，磁盘陈旧时提示重新启用
      const runtime = resolveConfiguredGatewayRuntime(gatewayId, gatewayModelId, {
        requireRunning: false,
        lockedProviderId: gatewayModelProviderId,
      });
      const expectedBaseUrl = runtime
        ? normalizeExpectedBaseUrl(toolId, {
            baseUrl: runtime.baseUrl,
            apiProtocol: runtime.providerProtocol,
          })
        : null;
      // info expected model 用地址型（providerId:modelId），与写盘侧口径一致
      // info （锁定供应商缺失时回退裸名，兼容存量按优先级写入的磁盘配置）
      const expectedModel =
        runtime && gatewayModelProviderId
          ? formatGatewayModelId(runtime.providerId, runtime.modelId)
          : gatewayModelId;
      const comparison = buildConnectionComparison(
        {
          providerId: gatewayId,
          model: expectedModel,
          gateway: true,
          baseUrl: expectedBaseUrl,
        },
        onDisk,
      );
      return {
        data: {
          matches: comparison.matches,
          current: {
            providerId: gatewayId,
            model: comparison.current.model,
            gateway: true,
          },
          onDisk: comparison.onDisk ?? undefined,
        },
      };
    }
    const gwProviderId = readGatewayProviderId(gatewayConfig);
    if (!gwProviderId) return { data: { matches: null } };
    // info 实际生效供应商 id（网关取底层供应商）
    return await auditWithProvider(toolId, state, gwProviderId, selectedProviderId, true);
  }
  // info 非网关模式：直接用面板所选供应商
  return await auditWithProvider(toolId, state, selectedProviderId, selectedProviderId, false);
}

// info 以指定供应商执行对账（expected 推导 + 读盘 + 比对；modelKey 为 store 记录 modelId 的条目键）
async function auditWithProvider(
  toolId: string,
  state: CodeCliToolState | undefined,
  providerId: string,
  modelKey: string,
  gateway: boolean,
): Promise<{ data: CliConnectionAuditResult }> {
  const resolved = await resolveProviderConfig(providerId);
  if (!resolved) return { data: { matches: null } };

  // info 模型取 store 记录的模型目录 id，剥离 provider 前缀得裸名
  const storedModelId =
    state?.providers?.[modelKey]?.modelId ??
    state?.providers?.[CLI_API_GATEWAY_PROVIDER_ID]?.modelId ??
    resolved.model ??
    null;
  if (!storedModelId) return { data: { matches: null } };
  const bareModel = stripModelProviderPrefix(storedModelId, providerId);

  const expectedModel = gateway ? formatGatewayModelId(providerId, bareModel) : bareModel;

  // info 读盘提取磁盘连接（非文件配置工具上面已拦截，这里 target 列表非空）
  const targets = getCliConfigTargets(toolId);
  const files = await readAllConfigFiles(targets);
  const onDisk = extractConnectionFromFiles(toolId, files);

  // info expected.baseUrl 按写盘侧相同归一化（否则 baseUrl 带版本段/缺 /v1 时对账恒误报）
  const expectedBaseUrl = normalizeExpectedBaseUrl(toolId, resolved);

  const comparison = buildConnectionComparison(
    {
      providerId,
      model: expectedModel,
      gateway,
      // info 网关地址端口动态变化，仅写盘瞬间有意义；网关模式跳过 baseUrl 比对（model 地址已含 providerId 足以检测切换）
      baseUrl: gateway ? null : expectedBaseUrl,
    },
    onDisk,
  );
  return {
    data: {
      matches: comparison.matches,
      current: {
        providerId,
        model: comparison.current.model,
        gateway,
      },
      onDisk: comparison.onDisk ?? undefined,
    },
  };
}

// info expected.baseUrl 归一化（与各工具写盘 builder 一一对应，保证对账两侧同口径）
function normalizeExpectedBaseUrl(
  toolId: string,
  resolved: { baseUrl: string | null; apiProtocol?: string },
): string | null {
  const raw = resolved.baseUrl;
  if (!raw) return null;
  switch (toolId) {
    case 'claude-code':
      // info claude 写盘：withoutTrailingApiVersion 原样（不补 /v1）
      return withoutTrailingApiVersion(raw);
    case 'openai-codex':
      // info codex 写盘：base_url 走 formatApiHost 补 /v1
      return formatApiHost(raw);
    case 'hermes':
      // info hermes 写盘：anthropic 去版本段，其余协议补 /v1（与 builder 同口径）
      return resolveHermesApiMode(resolved.apiProtocol) === 'anthropic_messages'
        ? withoutTrailingApiVersion(formatApiHost(raw, false))
        : formatApiHost(raw);
    case 'qwen-code':
    case 'kimi-code':
    case 'opencode':
      // info openai 系写盘：formatApiHost 补 /v1（已含版本段原样）
      return formatApiHost(raw);
    case 'minimax-code':
      // info MiniMax 写盘按 api 类型归一化：anthropic 去版本段，其余补 /v1（与 builder 同口径）
      return resolveMinimaxApi(resolved.apiProtocol) === 'anthropic-messages'
        ? withoutTrailingApiVersion(formatApiHost(raw, false))
        : formatApiHost(raw);
    case 'pi': {
      // info pi 写盘：按 api 类型归一化（google 补 /v1beta、openai 补 /v1、anthropic 裸 host）
      const api = piApiName(resolved.apiProtocol);
      return piBaseUrl(api, raw);
    }
    default:
      return raw;
  }
}
