// info 编码 CLI 后端 handler（配置/安装/升级/版本/终端/启动/配置读写与清除，写队列防并发）

import { CodeCliStore } from '../../store/ai/codeCli';
import {
  CodeCli,
  getCliConfigTargets,
  isFileConfiguredCli,
} from '../../../../../shared/types/codeCli';
import type {
  CliConfigTarget,
  CliConfigWriteFile,
  CodeCliConfigs,
  CodeCliId,
  CodeCliToolPreset,
  CodeCliToolState,
  LaunchToolInput,
  ResolvedProviderConfig,
  TerminalInfo,
} from '../../../../../shared/types/codeCli';
import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../../shared/data/presets/codeCliTools';
import { getProviderService } from '../../../openclaw/services/providers/provider-service';
import { getApiKey } from '../../../openclaw/utils/secure-storage';
import {
  installPackage,
  uninstallPackage,
  getInstalledVersion,
  getLatestVersion,
} from '../../../aiRuntime/codeCli/packageManager';
import {
  buildConfigFiles,
  clearConfigFiles,
  validateExistingConfigsParseable,
} from '../../../aiRuntime/codeCli/configBuilders';
import { buildOwnLoginFiles } from '../../../aiRuntime/codeCli/configOwnLogin';
import {
  writeConfigFiles as writeConfigFilesTx,
  readAllConfigFiles,
} from '../../../aiRuntime/codeCli/configWriter';
import { launchTool } from '../../../aiRuntime/codeCli/launcher';
import { getAvailableTerminals } from '../../../aiRuntime/codeCli/terminals';
import { withoutTrailingApiVersion } from '../../../aiRuntime/codeCli/configRender';

// info 写队列：串行化所有写 store / 写磁盘操作，避免并发覆盖
let configWriteQueue: Promise<unknown> = Promise.resolve();

function enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
  const run = configWriteQueue.then(task, task);
  configWriteQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

// info 工具语义 provider 名（写入配置文件 provider key 段，与部署域无关；OpenClaw 不走配置写盘链路）
const PROVIDER_NAME_BY_TOOL: Record<
  Exclude<CodeCli, CodeCli.OPENCLAW>,
  string
> = {
  [CodeCli.CLAUDE_CODE]: 'claude',
  [CodeCli.OPENAI_CODEX]: 'codex',
  [CodeCli.OPEN_CODE]: 'opencode',
  [CodeCli.GEMINI_CLI]: 'gemini',
  [CodeCli.QWEN_CODE]: 'qwen',
  [CodeCli.KIMI_CODE]: 'kimi',
  [CodeCli.PI]: 'pi',
  [CodeCli.QODER_CLI]: 'qoder',
  [CodeCli.GITHUB_COPILOT_CLI]: 'copilot',
};

// info 空工具状态
function createEmptyState(): CodeCliToolState {
  return { providers: {}, current: null, installStatus: 'not-installed' };
}

// info 剥离模型目录 id 的 provider 前缀（"anthropic/claude-sonnet-4-5" → "claude-sonnet-4-5"）
// info 前端模型目录 id 为 provider/model 完整格式，写盘/启动需裸模型名；无前缀时原样返回
function stripModelProviderPrefix(
  modelId: string,
  providerId?: string,
): string {
  if (!providerId) return modelId;
  const prefix = `${providerId}/`;
  return modelId.startsWith(prefix) ? modelId.slice(prefix.length) : modelId;
}

// info 解析 openclaw 模型供应商账户（单一路径：providerService 账户 + secure-storage 密钥）
async function resolveProviderConfig(
  providerId: string,
): Promise<ResolvedProviderConfig | null> {
  try {
    const providerService = getProviderService();
    if (!providerService) return null;
    let account = await providerService.getAccount(providerId);
    if (!account) {
      const accounts = await providerService.listAccounts();
      account =
        accounts.find(
          (item) => item.id === providerId || item.vendorId === providerId,
        ) ?? null;
    }
    if (!account) return null;
    const apiKey = await getApiKey(account.id);
    return {
      apiKey: apiKey || null,
      baseUrl: account.baseUrl || null,
      model: account.model || null,
      providerName: account.label || account.id,
      apiProtocol: account.apiProtocol,
    };
  } catch {
    return null;
  }
}

// info 启动时解析工具当前 provider（入参优先，其次取 store 中的 current）
async function resolveToolProvider(
  toolId: string,
  providerId?: string,
): Promise<ResolvedProviderConfig | null> {
  let pid = providerId;
  if (!pid) {
    const configs = await CodeCliStore.getConfigs();
    pid = configs[toolId as CodeCliId]?.current ?? undefined;
  }
  return pid ? resolveProviderConfig(pid) : null;
}

// info 解析网关运行时（懒加载避免循环依赖），返回网关地址/key
async function resolveGatewayRuntime(): Promise<{
  baseUrl: string;
  apiKey: string;
} | null> {
  try {
    const { resolveApiGatewayRuntime } =
      await import('../../../aiRuntime/runtimes/claudeCode/settingsBuilder');
    return await resolveApiGatewayRuntime();
  } catch {
    return null;
  }
}

// info 网关覆盖：真实 key 不落盘，baseUrl/apiKey 指向本地网关，model 转为 providerId:apiModelId 地址格式
// info modelOverride 可能是前端目录 id（provider/model），先剥离前缀再拼地址，避免双重前缀
function applyGatewayOverride(
  resolved: ResolvedProviderConfig,
  gatewayRuntime: { baseUrl: string; apiKey: string },
  providerId: string,
  modelOverride?: string,
): ResolvedProviderConfig {
  const rawModel = modelOverride ?? resolved.model ?? '';
  const model = stripModelProviderPrefix(rawModel, providerId);
  return {
    apiKey: gatewayRuntime.apiKey,
    baseUrl: gatewayRuntime.baseUrl,
    model: model ? `${providerId}:${model}` : null,
    providerName: resolved.providerName,
    // info 网关按供应商协议转发，协议需保留用于 npm/pi api 推导
    apiProtocol: resolved.apiProtocol,
  };
}

// info 构建启动环境变量（平台受管开关 + 已解析凭证按工具语义注入，面板所选模型优先）
// info key 与 baseUrl 独立判断：网关模式下 key 可能为空，仅注入 baseUrl 亦可用
// info gateway：gemini 网关模式强制 GOOGLE_GENAI_API_VERSION=v1beta（本地网关仅服务 /v1beta）
function buildLaunchEnv(
  preset: CodeCliToolPreset,
  resolved: ResolvedProviderConfig | null,
  modelOverride?: string,
  gateway = false,
): Record<string, string> {
  const env: Record<string, string> = {};
  if (preset.id === CodeCli.OPEN_CODE) env.OPENCODE_DISABLE_AUTOUPDATE = 'true';
  if (preset.id === CodeCli.GEMINI_CLI) env.GEMINI_CLI_TRUST_WORKSPACE = 'true';
  if (!resolved) return env;
  const model = modelOverride ?? resolved.model ?? '';
  switch (preset.id) {
    case CodeCli.CLAUDE_CODE:
      if (resolved.apiKey) env.ANTHROPIC_AUTH_TOKEN = resolved.apiKey;
      // info 与配置写入一致：Claude 二进制自行追加 /v1/messages，启动 env 同样去掉末尾 /v1
      if (resolved.baseUrl)
        env.ANTHROPIC_BASE_URL = withoutTrailingApiVersion(resolved.baseUrl);
      if (model) env.ANTHROPIC_MODEL = model;
      break;
    case CodeCli.OPENAI_CODEX:
      if (resolved.apiKey) env.OPENAI_API_KEY = resolved.apiKey;
      break;
    case CodeCli.GEMINI_CLI:
      if (resolved.apiKey) env.GEMINI_API_KEY = resolved.apiKey;
      // info 与配置写入一致：@google/genai 自行追加 /v1beta，启动 env 去掉末尾版本段
      if (resolved.baseUrl)
        env.GOOGLE_GEMINI_BASE_URL = withoutTrailingApiVersion(
          resolved.baseUrl,
        );
      if (gateway) env.GOOGLE_GENAI_API_VERSION = 'v1beta';
      break;
    case CodeCli.QWEN_CODE:
      if (resolved.apiKey) env.CHERRY_QWEN_API_KEY = resolved.apiKey;
      break;
    default:
      break;
  }
  return env;
}

// info 安装编排：标记中间态 → 安装 → 回读版本 → 落库（安装与升级共用）
async function runPackageInstall(
  preset: CodeCliToolPreset,
  pendingStatus: 'installing' | 'updating',
): Promise<{ ok: boolean; message?: string; version?: string }> {
  const configs = await CodeCliStore.getConfigs();
  const prev = configs[preset.id] ?? createEmptyState();
  configs[preset.id] = { ...prev, installStatus: pendingStatus };
  await CodeCliStore.saveConfigs(configs);

  const install = await installPackage(preset.packageName);
  if (!install.ok) {
    configs[preset.id] = { ...configs[preset.id]!, installStatus: 'error' };
    await CodeCliStore.saveConfigs(configs);
    return { ok: false, message: install.message };
  }
  const version = await getInstalledVersion(preset);
  configs[preset.id] = {
    ...configs[preset.id]!,
    installStatus: 'installed',
    version: version ?? undefined,
  };
  await CodeCliStore.saveConfigs(configs);
  return { ok: true, version: version ?? undefined };
}

// info 获取配置（per-tool map）
export async function getConfigHandler(): Promise<{ data: CodeCliConfigs }> {
  return { data: await CodeCliStore.getConfigs() };
}

// info 保存配置（全量覆盖，写队列串行化）
export async function saveConfigHandler({
  requestBody,
}: {
  requestBody: { body: CodeCliConfigs };
}): Promise<{ data: { ok: boolean } }> {
  const configs = requestBody.body;
  await enqueueWrite(() => CodeCliStore.saveConfigs(configs));
  return { data: { ok: true } };
}

// info 安装工具（真实 npm install + 版本回读）
export async function installToolHandler({
  requestBody,
}: {
  requestBody: { body: { toolId: string } };
}): Promise<{ data: { ok: boolean; message?: string; version?: string } }> {
  const preset = CODE_CLI_TOOL_PRESET_MAP[requestBody.body.toolId as CodeCliId];
  if (!preset)
    return {
      data: {
        ok: false,
        message: `未知的 CLI 工具: ${requestBody.body.toolId}`,
      },
    };
  return {
    data: await enqueueWrite(() => runPackageInstall(preset, 'installing')),
  };
}

// info 升级工具（重新安装覆盖旧版本）
export async function upgradeToolHandler({
  requestBody,
}: {
  requestBody: { body: { toolId: string } };
}): Promise<{ data: { ok: boolean; message?: string; version?: string } }> {
  const preset = CODE_CLI_TOOL_PRESET_MAP[requestBody.body.toolId as CodeCliId];
  if (!preset)
    return {
      data: {
        ok: false,
        message: `未知的 CLI 工具: ${requestBody.body.toolId}`,
      },
    };
  return {
    data: await enqueueWrite(() => runPackageInstall(preset, 'updating')),
  };
}

// info 移除工具（npm uninstall + 重置状态）
export async function removeToolHandler({
  requestBody,
}: {
  requestBody: { body: { toolId: string } };
}): Promise<{ data: { ok: boolean; message?: string } }> {
  const { toolId } = requestBody.body;
  const preset = CODE_CLI_TOOL_PRESET_MAP[toolId as CodeCliId];
  if (!preset)
    return { data: { ok: false, message: `未知的 CLI 工具: ${toolId}` } };
  return {
    data: await enqueueWrite(async () => {
      const result = await uninstallPackage(preset.packageName);
      if (!result.ok) return { ok: false, message: result.message };
      const configs = await CodeCliStore.getConfigs();
      if (configs[preset.id]) {
        configs[preset.id] = createEmptyState();
        await CodeCliStore.saveConfigs(configs);
      }
      return { ok: true };
    }),
  };
}

// info 检测已安装版本（读全局 bin 目录下可执行文件）
export async function checkVersionHandler({
  requestBody,
}: {
  requestBody: { body: { toolId: string } };
}): Promise<{ data: { version: string | null } }> {
  const preset = CODE_CLI_TOOL_PRESET_MAP[requestBody.body.toolId as CodeCliId];
  if (!preset) return { data: { version: null } };
  return { data: { version: await getInstalledVersion(preset) } };
}

// info 检测 npm 最新版本
export async function getLatestVersionHandler({
  requestBody,
}: {
  requestBody: { body: { toolId: string } };
}): Promise<{ data: { version: string | null } }> {
  const preset = CODE_CLI_TOOL_PRESET_MAP[requestBody.body.toolId as CodeCliId];
  if (!preset) return { data: { version: null } };
  return { data: { version: await getLatestVersion(preset.packageName) } };
}

// info 获取可用终端列表（三平台 + 缓存）
export async function getAvailableTerminalsHandler(): Promise<{
  data: { terminals: TerminalInfo[] };
}> {
  return { data: { terminals: await getAvailableTerminals() } };
}

// info 启动 CLI 工具（三平台终端唤起 + env 注入）
export async function launchToolHandler({
  requestBody,
}: {
  requestBody: { body: LaunchToolInput };
}): Promise<{ data: { success: boolean; message?: string } }> {
  const input = requestBody.body;
  const preset = CODE_CLI_TOOL_PRESET_MAP[input.toolId as CodeCliId];
  if (!preset)
    return {
      data: { success: false, message: `未知的 CLI 工具: ${input.toolId}` },
    };
  // info 可执行文件名白名单：拒绝绕过 preset 指定任意命令，防止注入执行
  if (input.executable !== preset.executable)
    return {
      data: {
        success: false,
        message: `可执行文件名不匹配: ${input.executable}`,
      },
    };
  const resolved = await resolveToolProvider(input.toolId, input.providerId);
  let launchResolved = resolved;
  if (input.gateway) {
    if (!input.providerId || !resolved) {
      return {
        data: { success: false, message: '网关模式需要指定 providerId' },
      };
    }
    const gatewayRuntime = await resolveGatewayRuntime();
    if (!gatewayRuntime) {
      return {
        data: {
          success: false,
          message: '本地网关启动失败，无法以网关模式启动',
        },
      };
    }
    launchResolved = applyGatewayOverride(
      resolved,
      gatewayRuntime,
      input.providerId,
      input.modelId,
    );
  }
  // info 非网关：modelId 可能为前端目录 id（provider/model），剥离前缀后透传，避免 ANTHROPIC_MODEL 带斜杠
  const rawModelId =
    !input.gateway && input.modelId && input.providerId
      ? stripModelProviderPrefix(input.modelId, input.providerId)
      : input.modelId;
  // info 网关模式：modelId 以地址格式传入（gemini 启动 --model 与配置文件一致）
  const launchInput: LaunchToolInput =
    input.gateway && launchResolved?.model
      ? { ...input, modelId: launchResolved.model }
      : rawModelId
        ? { ...input, modelId: rawModelId }
        : input;
  return {
    data: await launchTool(
      launchInput,
      buildLaunchEnv(
        preset,
        launchResolved,
        input.gateway ? undefined : rawModelId,
        input.gateway === true,
      ),
    ),
  };
}

// info 解析 Provider 配置（单一路径，无网关兜底）
export async function resolveProviderHandler({
  requestBody,
}: {
  requestBody: { body: { providerId: string } };
}): Promise<{ data: ResolvedProviderConfig | null }> {
  const { providerId } = requestBody.body;
  if (!providerId) return { data: null };
  return { data: await resolveProviderConfig(providerId) };
}

// info 配置写入入参（provider 选择 / 仅 apiKey / 自定义 raw 配置 / 网关模式 / own-login / raw 多文件写回）
interface WriteConfigInput {
  toolId: string;
  providerId?: string;
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  config?: Record<string, unknown>;
  // info 模型元数据（前端模型目录透传，builders 用于写 modelLabel/contextWindow/reasoning）
  modelMeta?: {
    modelLabel?: string;
    contextWindow?: number;
    supportsReasoning?: boolean;
  };
  gateway?: boolean;
  ownLogin?: boolean;
  // info raw 多文件原样写回（仅允许受管目标路径）
  rawWrite?: boolean;
  files?: { target: string; content: string }[];
}

// info 写入配置文件（结构化输入 → builders → 事务写入，写队列串行化）
export async function writeConfigFilesHandler({
  requestBody,
}: {
  requestBody: { body: WriteConfigInput };
}): Promise<{ data: { success: boolean; message?: string } }> {
  const {
    toolId,
    providerId,
    apiKey,
    baseUrl,
    model,
    modelMeta,
    config,
    gateway,
    ownLogin,
    rawWrite,
    files,
  } = requestBody.body;
  const preset = CODE_CLI_TOOL_PRESET_MAP[toolId as CodeCliId];
  if (!preset)
    return { data: { success: false, message: `未知的 CLI 工具: ${toolId}` } };
  if (!isFileConfiguredCli(preset.id))
    return {
      data: { success: false, message: `${preset.name} 无需写入配置文件` },
    };

  // info raw 多文件写回：仅允许写受管目标路径，原样落盘
  if (rawWrite) {
    const targets = getCliConfigTargets(preset.id);
    const allowedTargets = new Set<string>(targets);
    const rawWriteFiles: CliConfigWriteFile[] = (files ?? [])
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
    const rawResult = await enqueueWrite(() =>
      writeConfigFilesTx(preset.id, rawWriteFiles),
    );
    return {
      data: rawResult.ok
        ? { success: true }
        : { success: false, message: rawResult.message },
    };
  }

  // info own-login：CLI 使用自身登录态，仅写入工具参数，剥离受管凭证/模型键
  if (ownLogin) {
    const targets = getCliConfigTargets(preset.id);
    const existing = await readAllConfigFiles(targets);
    const parseError = validateExistingConfigsParseable(existing);
    if (parseError) return { data: { success: false, message: parseError } };
    const ownLoginFiles = buildOwnLoginFiles(
      {
        preset,
        providerName: PROVIDER_NAME_BY_TOOL[preset.id],
        configBlob: config,
      },
      existing,
    );
    const ownResult = await enqueueWrite(() =>
      writeConfigFilesTx(preset.id, ownLoginFiles),
    );
    return {
      data: ownResult.ok
        ? { success: true }
        : { success: false, message: ownResult.message },
    };
  }

  let apiKeyValue = apiKey ?? '';
  let baseUrlValue = baseUrl ?? '';
  let modelValue = model ?? '';
  if (apiKey === undefined && providerId) {
    const provider = await resolveProviderConfig(providerId);
    if (!provider)
      return {
        data: {
          success: false,
          message: `未找到 Provider 配置: ${providerId}`,
        },
      };
    if (!provider.apiKey)
      return {
        data: {
          success: false,
          message: `Provider ${providerId} 未配置 API Key`,
        },
      };
    apiKeyValue = provider.apiKey;
    baseUrlValue = provider.baseUrl ?? '';
    // info 显式传入的 model 优先（网关模式用户所选模型），否则回退 provider 默认模型
    // info 前端 model 可能为目录 id（provider/model），剥离前缀后写盘
    modelValue = stripModelProviderPrefix(
      model ?? provider.model ?? '',
      providerId,
    );
  }
  if (!apiKeyValue && !providerId)
    return {
      data: { success: false, message: '缺少 providerId 或 apiKey 参数' },
    };
  if (!modelValue && providerId) {
    const configs = await CodeCliStore.getConfigs();
    // info store 中的 modelId 为模型目录完整 id，同样剥离 provider 前缀
    modelValue = stripModelProviderPrefix(
      configs[preset.id]?.providers?.[providerId]?.modelId ?? '',
      providerId,
    );
  }
  // info 空模型校验：provider-less 工具已在上游拦截，此处必须携带模型，避免写入空模型字段
  if (!modelValue)
    return {
      data: { success: false, message: '缺少模型参数，请先在面板中选择模型' },
    };

  // info 网关模式：baseUrl/apiKey 指向本地网关，真实 key 不落盘，model 转地址格式
  let apiProtocol: ResolvedProviderConfig['apiProtocol'];
  if (gateway) {
    if (!providerId) {
      return {
        data: { success: false, message: '网关模式需要指定 providerId' },
      };
    }
    const gatewayRuntime = await resolveGatewayRuntime();
    if (!gatewayRuntime) {
      return {
        data: {
          success: false,
          message: '本地网关启动失败，无法以网关模式写入配置',
        },
      };
    }
    apiKeyValue = gatewayRuntime.apiKey;
    baseUrlValue = gatewayRuntime.baseUrl;
    modelValue = modelValue ? `${providerId}:${modelValue}` : '';
    const provider = await resolveProviderConfig(providerId);
    apiProtocol = provider?.apiProtocol;
  } else if (providerId) {
    const provider = await resolveProviderConfig(providerId);
    apiProtocol = provider?.apiProtocol;
  }

  // info 读取磁盘已有配置（合并保留用户自定义内容，与 own-login/clear 分支一致）
  const targets = getCliConfigTargets(preset.id);
  const existing = await readAllConfigFiles(targets);
  // info 写回防护：磁盘配置语法错误时中止，避免解析为空后覆盖清空用户原有配置
  const parseError = validateExistingConfigsParseable(existing);
  if (parseError) return { data: { success: false, message: parseError } };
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
      },
      apiProtocol: apiProtocol ?? undefined,
      configBlob: config,
      gateway: gateway === true,
    },
    existing,
  );
  const result = await enqueueWrite(() =>
    writeConfigFilesTx(preset.id, configFiles),
  );
  return {
    data: result.ok
      ? { success: true }
      : { success: false, message: result.message },
  };
}

// info 读取磁盘上已生成的配置文件（供 raw 编辑回显）
export async function readConfigFilesHandler({
  requestBody,
}: {
  requestBody: { body: { toolId: string } };
}): Promise<{ data: { files: { target: string; content: string | null }[] } }> {
  const { toolId } = requestBody.body;
  const preset = CODE_CLI_TOOL_PRESET_MAP[toolId as CodeCliId];
  if (!preset || !isFileConfiguredCli(preset.id))
    return { data: { files: [] } };
  const targets = getCliConfigTargets(preset.id);
  const contents = await readAllConfigFiles(targets);
  return {
    data: {
      files: targets.map((target) => ({
        target,
        content: contents[target] ?? null,
      })),
    },
  };
}

// info 清除平台受管配置片段（保留用户自定义配置）
export async function clearConfigHandler({
  requestBody,
}: {
  requestBody: { body: { toolId: string } };
}): Promise<{ data: { success: boolean; message?: string } }> {
  const { toolId } = requestBody.body;
  const preset = CODE_CLI_TOOL_PRESET_MAP[toolId as CodeCliId];
  if (!preset || !isFileConfiguredCli(preset.id))
    return { data: { success: true } };
  const targets = getCliConfigTargets(preset.id);
  const existing = await readAllConfigFiles(targets);
  // info 写回防护：磁盘配置语法错误时中止，避免解析为空后覆盖清空用户原有配置
  const parseError = validateExistingConfigsParseable(existing);
  if (parseError) return { data: { success: false, message: parseError } };
  const files = clearConfigFiles(preset, existing);
  if (files.length === 0) return { data: { success: true } };
  const result = await enqueueWrite(() => writeConfigFilesTx(preset.id, files));
  return {
    data: result.ok
      ? { success: true }
      : { success: false, message: result.message },
  };
}
