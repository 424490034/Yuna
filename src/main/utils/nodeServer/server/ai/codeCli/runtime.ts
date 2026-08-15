// info 编码 CLI 后端共享运行时：写队列 / provider 解析 / 网关覆盖 / 启动 env / 安装状态机

import { CodeCliStore } from '../../../store/ai/codeCli';
import { CodeCli } from '../../../../../../shared/types/codeCli';
import type {
  CodeCliId,
  CodeCliToolPreset,
  CodeCliToolState,
  InstallStatus,
  ResolvedProviderConfig,
} from '../../../../../../shared/types/codeCli';
import { getProviderService } from '../../../../openclaw/services/providers/provider-service';
import { getApiKey } from '../../../../openclaw/utils/secure-storage';
import {
  installPackage,
  getInstalledVersion,
} from '../../../../aiRuntime/codeCli/packageManager';
import { withoutTrailingApiVersion } from '../../../../aiRuntime/codeCli/configRender';

// info 写队列：串行化所有写 store / 写磁盘操作，避免并发覆盖
let configWriteQueue: Promise<unknown> = Promise.resolve();

export function enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
  const run = configWriteQueue.then(task, task);
  configWriteQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

// info 工具语义 provider 名（写入配置文件 provider key 段，与部署域无关；OpenClaw 不走配置写盘链路）
export const PROVIDER_NAME_BY_TOOL: Record<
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
export function createEmptyState(): CodeCliToolState {
  return { providers: {}, current: null, installStatus: 'not-installed' };
}

// info 剥离模型目录 id 的 provider 前缀（"anthropic/claude-sonnet-4-5" → "claude-sonnet-4-5"）
// info 前端模型目录 id 为 provider/model 完整格式，写盘/启动需裸模型名；无前缀时原样返回
export function stripModelProviderPrefix(
  modelId: string,
  providerId?: string,
): string {
  if (!providerId) return modelId;
  const prefix = `${providerId}/`;
  return modelId.startsWith(prefix) ? modelId.slice(prefix.length) : modelId;
}

// info 解析 openclaw 模型供应商账户（单一路径：providerService 账户 + secure-storage 密钥）
export async function resolveProviderConfig(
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
export async function resolveToolProvider(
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
export async function resolveGatewayRuntime(): Promise<{
  baseUrl: string;
  apiKey: string;
} | null> {
  try {
    const { resolveApiGatewayRuntime } = await import(
      '../../../../aiRuntime/runtimes/claudeCode/settingsBuilder'
    );
    return await resolveApiGatewayRuntime();
  } catch {
    return null;
  }
}

// info 网关覆盖：真实 key 不落盘，baseUrl/apiKey 指向本地网关，model 转为 providerId:apiModelId 地址格式
// info modelOverride 可能是前端目录 id（provider/model），先剥离前缀再拼地址，避免双重前缀
export function applyGatewayOverride(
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
export function buildLaunchEnv(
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

// info 落库安装状态：保存失败（磁盘满等）时回退 error 状态再保存一次，避免 installStatus 永久卡在 installing/updating
// info 在写队列内读取最新 configs，避免旧快照覆盖其他并发写操作
export async function saveInstallStatus(
  toolId: CodeCliId,
  status: InstallStatus,
  version?: string,
): Promise<boolean> {
  return enqueueWrite(async () => {
    const configs = await CodeCliStore.getConfigs();
    const prev = configs[toolId] ?? createEmptyState();
    configs[toolId] = { ...prev, installStatus: status };
    if (version !== undefined) {
      configs[toolId].version = version;
    }
    try {
      await CodeCliStore.saveConfigs(configs);
      return true;
    } catch {
      // info 保存失败：回退 error 状态后重试保存一次，保证状态机闭合
      configs[toolId] = { ...configs[toolId]!, installStatus: 'error' };
      try {
        await CodeCliStore.saveConfigs(configs);
        return false;
      } catch {
        // info 磁盘持续不可写，放弃兜底交由上层感知失败
        return false;
      }
    }
  });
}

// info 安装编排：标记中间态 → 安装 → 回读版本 → 落库（安装与升级共用）
// info 仅状态落库进入写队列，npm install（最长 120s）不持有写队列，避免阻塞其他配置写操作
export async function runPackageInstall(
  preset: CodeCliToolPreset,
  pendingStatus: 'installing' | 'updating',
): Promise<{ ok: boolean; message?: string; version?: string }> {
  if (!(await saveInstallStatus(preset.id, pendingStatus))) {
    return { ok: false, message: '保存安装状态失败，请检查磁盘空间' };
  }

  const install = await installPackage(preset.packageName);
  if (!install.ok) {
    await saveInstallStatus(preset.id, 'error');
    return { ok: false, message: install.message };
  }
  const version = await getInstalledVersion(preset);
  if (
    !(await saveInstallStatus(preset.id, 'installed', version ?? undefined))
  ) {
    return { ok: false, message: '安装成功但保存状态失败，请检查磁盘空间' };
  }
  return { ok: true, version: version ?? undefined };
}

// info 掩码 API Key（保留前 4 后 4 位，防止经局域网/HTTP 明文下发完整密钥）
export function maskApiKey(apiKey: string): string {
  if (apiKey.length <= 8) return '****';
  return `${apiKey.slice(0, 4)}****${apiKey.slice(-4)}`;
}
