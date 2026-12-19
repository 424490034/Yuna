// info 编码 CLI 配置写入 handler（结构化输入 → builders → 事务写入，写队列串行化）

import { BinaryPreferenceStore } from '../../../store/ai/binaryPreference';
import {
  getCliConfigTargets,
  isFileConfiguredCli,
} from '../../../../../../shared/types/codeCli';
import type {
  CliConfigTarget,
  CliConfigWriteFile,
  CliGatewaySource,
  CodeCliId,
  ResolvedProviderConfig,
} from '../../../../../../shared/types/codeCli';
import {
  resolveConfiguredGatewayRuntime,
  type ConfiguredGatewayRuntime,
} from '../../../../aiRuntime/gateway/localGateway/localGatewayConfiguredRuntime';
import { isGatewayProtocolCompatibleWithCli } from '../../../../../../shared/ide/codeCliGatewayProtocols';
import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../../../shared/data/presets/codeCliTools';
import { formatGatewayModelId } from '../../../../../../shared/utils/apiGateway';
import {
  buildConfigFiles,
  validateExistingConfigsParseable,
} from '../../../../aiRuntime/codeCli/configBuilders';
import { buildPlatformMcpForCli } from '../../../../aiRuntime/codeCli/configBuilders/mcp';
import { buildOwnLoginFiles } from '../../../../aiRuntime/codeCli/configOwnLogin';
import {
  readAllConfigFiles,
} from '../../../../aiRuntime/codeCli/configWriter';
import {
  persistConfigFiles,
  stripModelProviderPrefix,
  resolveProviderConfig,
  resolveGatewayRuntime,
  enqueueWrite,
  createEmptyState,
  PROVIDER_NAME_BY_TOOL,
} from './runtime';

// info 配置写入入参（provider 选择 / 仅 apiKey / 自定义 raw 配置 / 网关模式 / own-login / raw 多文件写回）
export interface WriteConfigInput {
  toolId: string;
  providerId?: string;
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  config?: Record<string, unknown>;
  // info 模型元数据（前端模型目录透传，builders 用于写 modelLabel/contextWindow/reasoning/image）
  modelMeta?: {
    modelLabel?: string;
    contextWindow?: number;
    supportsReasoning?: boolean;
    supportsImage?: boolean;
  };
  gateway?: boolean;
  // info 网关来源（缺省 builtin）；configured 时使用已配置本地模型网关
  gatewaySource?: CliGatewaySource;
  // info 已配置本地模型网关 id（仅 configured 模式）
  gatewayId?: string;
  // info 已配置网关模型 id（裸模型名，仅 configured 模式）
  gatewayModelId?: string;
  // info 已配置网关锁定底层供应商 id（仅 configured 模式，缺省按网关优先级挑选）
  gatewayModelProviderId?: string;
  ownLogin?: boolean;
  // info raw 多文件原样写回（仅允许受管目标路径）
  rawWrite?: boolean;
  files?: { target: string; content: string }[];
  // info Claude detailed 模式：不写主模型，角色模型写 env（区别于 model:undefined 的"未传"）
  noPrimaryModel?: boolean;
  // info enable 语义：写盘成功后将工具 current 指向该 provider（仅 ACP 驱动启用；面板路径由前端管理）
  updateCurrent?: boolean;
}

// info 结构化写盘可复用入参（raw 多文件/own-login 为 handler 专属分支，不在核心路径内）
export type WriteForProviderInput = Omit<
  WriteConfigInput,
  'rawWrite' | 'ownLogin' | 'files'
>;

// info 结构化写盘核心路径（provider 解析 → 模型解析 → 网关分支 → builders 构建 → 事务落盘）
// info HTTP handler 与 ACP 模型驱动启动共用；ACP 侧以 updateCurrent 启用面板联动
export async function writeForProvider(
  input: WriteForProviderInput,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const {
    toolId,
    providerId,
    apiKey,
    baseUrl,
    model,
    modelMeta,
    config,
    gateway,
    gatewaySource,
    gatewayId,
    gatewayModelId,
    gatewayModelProviderId,
    noPrimaryModel,
    updateCurrent,
  } = input;
  const preset = CODE_CLI_TOOL_PRESET_MAP[toolId as CodeCliId];
  if (!preset) return { ok: false, message: `未知的 CLI 工具: ${toolId}` };
  if (!isFileConfiguredCli(preset.id))
    return { ok: false, message: `${preset.name} 无需写入配置文件` };

  let apiKeyValue = apiKey ?? '';
  let baseUrlValue = baseUrl ?? '';
  let modelValue = model ?? '';
  // info 非网关直连时缓存的 provider 解析结果（凭证解析 / apiProtocol / fallbackModels 透传共用）
  let directProvider: ResolvedProviderConfig | null = null;
  // info 网关来源（缺省 builtin，兼容历史配置）
  const source = gatewaySource ?? 'builtin';
  // info 已配置网关模式：直接按网关 id + 模型解析连接，不依赖底层供应商账户
  const isConfiguredGateway = gateway === true && source === 'configured';
  // info 已配置网关解析结果（读到后复用，避免重复解析）
  let configuredGateway: ConfiguredGatewayRuntime | null = null;
  // info 网关入站协议（网关分支填充）
  let apiProtocol: ResolvedProviderConfig['apiProtocol'];

  if (isConfiguredGateway) {
    // info 已配置网关入参校验：网关 id 与模型缺一不可
    const targetGatewayId = gatewayId?.trim() ?? '';
    const targetModel = (gatewayModelId ?? model ?? '').trim();
    if (!targetGatewayId)
      return { ok: false, message: '网关模式需要指定已配置网关 id' };
    if (!targetModel)
      return { ok: false, message: '缺少模型参数，请先在面板中选择模型' };
    // info 仅运行中的网关可用（与面板可选项保持一致）；锁定配置时选定的底层供应商
    configuredGateway = resolveConfiguredGatewayRuntime(targetGatewayId, targetModel, {
      lockedProviderId: gatewayModelProviderId?.trim() || null,
    });
    if (!configuredGateway) {
      return {
        ok: false,
        message: '所选本地模型网关未运行或模型不可用，请先在设置中启动该网关',
      };
    }
    // info 协议必须与工具兼容（面板已过滤，主进程同口径兜底）
    if (!isGatewayProtocolCompatibleWithCli(toolId, configuredGateway.protocol)) {
      return {
        ok: false,
        message: `所选本地模型网关协议与 ${preset.name} 不兼容`,
      };
    }
    apiKeyValue = configuredGateway.apiKey;
    baseUrlValue = configuredGateway.baseUrl;
    // info 写地址型模型（providerId:modelId）：body.model 即供应商锁定路由，
    // info 与外部客户端经 /v1/models 拿到的地址型 id 同构（同模型多供应商时不再按优先级静默改路由）
    try {
      modelValue = formatGatewayModelId(
        configuredGateway.providerId,
        configuredGateway.modelId,
      );
    } catch (error) {
      return {
        ok: false,
        message: error instanceof Error ? error.message : String(error),
      };
    }
    apiProtocol = configuredGateway.providerProtocol;
  } else {
    // info 空 key（含显式传空串）且带 providerId：一律走 provider 解析，避免 apiKey:'' 绕过空 key 拦截
    // info 解析结果缓存到 directProvider，后续 apiProtocol/fallbackModels 透传复用，避免重复解析
    if ((!apiKey || apiKey === '') && providerId) {
      directProvider = await resolveProviderConfig(providerId);
      if (!directProvider) return { ok: false, message: `未找到 Provider 配置: ${providerId}` };
      if (!directProvider.apiKey)
        return { ok: false, message: `Provider ${providerId} 未配置 API Key` };
      apiKeyValue = directProvider.apiKey;
      baseUrlValue = directProvider.baseUrl ?? '';
      // info detailed 模式（noPrimaryModel）跳过主模型回退，避免错误写入账户默认模型
      modelValue = noPrimaryModel
        ? ''
        : stripModelProviderPrefix(
            model ?? directProvider.model ?? '',
            providerId,
          );
    }
    if (!apiKeyValue && !providerId)
      return { ok: false, message: '缺少 providerId 或 apiKey 参数' };
    if (!modelValue && providerId && !noPrimaryModel) {
      const configs = await BinaryPreferenceStore.getToolStates();
      // info store 中的 modelId 为模型目录完整 id，同样剥离 provider 前缀
      modelValue = stripModelProviderPrefix(
        configs[preset.id]?.providers?.[providerId]?.modelId ?? '',
        providerId,
      );
    }
    // info 空模型校验：provider-less 工具已上游拦截；detailed 模式（noPrimaryModel）允许无主模型（角色模型写 env）
    if (!modelValue && !noPrimaryModel)
      return { ok: false, message: '缺少模型参数，请先在面板中选择模型' };

    // info 网关模式：baseUrl/apiKey 指向本地网关，真实 key 不落盘，model 转地址格式
    if (gateway) {
      if (!providerId) {
        return { ok: false, message: '网关模式需要指定 providerId' };
      }
      // info 网关模式同样要求账户存在真实 apiKey，与启动路径错误提示保持一致
      const provider = await resolveProviderConfig(providerId);
      if (!provider) return { ok: false, message: `未找到 Provider 配置: ${providerId}` };
      if (!provider.apiKey)
        return { ok: false, message: `Provider ${providerId} 未配置 API Key` };
      const gatewayRuntime = await resolveGatewayRuntime();
      if (!gatewayRuntime) {
        return { ok: false, message: '本地网关启动失败，无法以网关模式写入配置' };
      }
      apiKeyValue = gatewayRuntime.apiKey;
      baseUrlValue = gatewayRuntime.baseUrl;
      // info 网关地址走统一格式化函数：供应商标识含冒号时直接报错，
      // info 避免产出 "a:b:model" 这类无法回拆的地址（写盘成功但网关解析到错误供应商）
      try {
        modelValue = modelValue ? formatGatewayModelId(providerId, modelValue) : '';
      } catch (error) {
        return {
          ok: false,
          message: error instanceof Error ? error.message : String(error),
        };
      }
      apiProtocol = provider.apiProtocol;
    } else if (providerId && !directProvider) {
      // info 空 key 路径已缓存 provider 时直接复用，避免重复解析
      directProvider = await resolveProviderConfig(providerId);
      apiProtocol = directProvider?.apiProtocol;
    } else if (providerId && directProvider) {
      apiProtocol = directProvider.apiProtocol;
    }
  }

  // info 读取磁盘已有配置（合并保留用户自定义内容，与 own-login/clear 分支一致）
  const targets = getCliConfigTargets(preset.id);
  const existing = await readAllConfigFiles(targets);
  // info 写回防护：磁盘配置语法错误时中止，避免解析为空后覆盖清空用户原有配置
  const parseError = validateExistingConfigsParseable(existing);
  if (parseError) return { ok: false, message: parseError };
  // info 平台 MCP 目录分方言投影（读取失败返回空不影响写入），所有文件型受管 CLI 均注入
  const platformMcp = await buildPlatformMcpForCli(preset.id);
  // info 备用模型透传：直连用裸模型名；网关转 providerId:apiModelId 地址格式供网关路由
  // info 空列表/未配置/无 providerId 不设键（undefined），保持 resolved 形状与既有契约一致
  const directFallbackModels = directProvider?.fallbackModels;
  const fallbackModelsForConfig =
    providerId && directFallbackModels && directFallbackModels.length > 0
      ? gateway
        ? directFallbackModels.map((m) => formatGatewayModelId(providerId, m))
        : directFallbackModels
      : undefined;
  const configFiles = buildConfigFiles(
    {
      preset,
      providerName: PROVIDER_NAME_BY_TOOL[preset.id],
      resolved: {
        apiKey: apiKeyValue,
        baseUrl: baseUrlValue,
        model: modelValue,
        // info 模型展示名/上下文窗口/推理能力由前端模型目录透传，缺省时 builders 回退 model id
        modelLabel: modelMeta?.modelLabel,
        contextWindow: modelMeta?.contextWindow,
        supportsReasoning: modelMeta?.supportsReasoning,
        supportsImage: modelMeta?.supportsImage,
        fallbackModels: fallbackModelsForConfig,
      },
      apiProtocol: apiProtocol ?? undefined,
      configBlob: config,
      platformMcp,
      gateway: gateway === true,
    },
    existing,
  );
  const result = await persistConfigFiles(preset, configFiles);
  if (!result.ok) return { ok: false, message: result.message };
  // info enable 语义（updateCurrent）：写盘成功后将 current 指向该 provider（ACP 驱动联动面板）
  // info 独立排队任务：persistConfigFiles 内部已占用写队列，嵌套排队会死锁，此处串行追加
  if (updateCurrent && providerId) {
    await enqueueWrite(async () => {
      const states = await BinaryPreferenceStore.getToolStates();
      const prev = states[preset.id] ?? createEmptyState();
      await BinaryPreferenceStore.setToolState(preset.id, {
        ...prev,
        current: providerId,
      });
    });
  }
  return { ok: true };
}

// info 配置写入 HTTP handler（raw/own-login 专属分支分派 + 结构化路径委托可复用函数）
export async function writeConfigFilesHandler({
  requestBody,
}: {
  requestBody: { body: WriteConfigInput };
}): Promise<{ data: { success: boolean; message?: string } }> {
  const body = requestBody.body;
  const preset = CODE_CLI_TOOL_PRESET_MAP[body.toolId as CodeCliId];
  if (!preset)
    return { data: { success: false, message: `未知的 CLI 工具: ${body.toolId}` } };
  if (!isFileConfiguredCli(preset.id))
    return {
      data: { success: false, message: `${preset.name} 无需写入配置文件` },
    };

  // info raw 多文件写回：仅允许写受管目标路径，原样落盘
  if (body.rawWrite) {
    const targets = getCliConfigTargets(preset.id);
    const allowedTargets = new Set<string>(targets);
    const rawWriteFiles: CliConfigWriteFile[] = (body.files ?? [])
      .filter(
        (file) =>
          allowedTargets.has(file.target) && typeof file.content === 'string',
      )
      .map((file) => ({
        target: file.target as CliConfigTarget,
        content: file.content,
      }));
    if (rawWriteFiles.length === 0)
      return { data: { success: false, message: '没有可写入的受管配置文件' } };
    const rawResult = await persistConfigFiles(preset, rawWriteFiles);
    return {
      data: rawResult.ok
        ? { success: true }
        : { success: false, message: rawResult.message },
    };
  }

  // info own-login：CLI 使用自身登录态，仅写入工具参数，剥离受管凭证/模型键
  if (body.ownLogin) {
    const targets = getCliConfigTargets(preset.id);
    const existing = await readAllConfigFiles(targets);
    const parseError = validateExistingConfigsParseable(existing);
    if (parseError) return { data: { success: false, message: parseError } };
    const ownLoginFiles = buildOwnLoginFiles(
      {
        preset,
        providerName: PROVIDER_NAME_BY_TOOL[preset.id],
        configBlob: body.config,
      },
      existing,
    );
    const ownResult = await persistConfigFiles(preset, ownLoginFiles);
    return {
      data: ownResult.ok
        ? { success: true }
        : { success: false, message: ownResult.message },
    };
  }

  // info 结构化写盘：委托可复用核心路径（面板路径不联动 current，语义与既有行为一致）
  const result = await writeForProvider(body);
  return {
    data: result.ok
      ? { success: true }
      : { success: false, message: result.message },
  };
}
