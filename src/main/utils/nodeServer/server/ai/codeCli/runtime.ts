// info 编码 CLI 后端共享运行时：写队列 / provider 解析 / 网关覆盖 / 启动 env / 安装状态机

import { aiLogger } from '../../../../logger';
import { BinaryManager } from '../../../../binary/BinaryManager';
import { BinaryPreferenceStore } from '../../../store/ai/binaryPreference';
import { CodeCli } from '../../../../../../shared/types/codeCli';
import type {
  CliConfigWriteFile,
  CliProviderConfig,
  CodeCliToolPreset,
  CodeCliToolState,
  InstallStatus,
  ResolvedProviderConfig,
} from '../../../../../../shared/types/codeCli';
import { getProviderService } from '../../../../openclaw/services/providers/provider-service';
import { getApiKey } from '../../../../openclaw/utils/secure-storage';
import { getProviderApiKeyFromOpenClaw } from '../../../../openclaw/utils/openclaw-auth';
import { formatGatewayModelId } from '../../../../../../shared/utils/apiGateway';
import { probeSystemExecutable } from '../../../../aiRuntime/codeCli/systemProbe';
import { QWEN_API_KEY_ENV } from '../../../../aiRuntime/codeCli/constants';
import { withoutTrailingApiVersion } from '../../../../aiRuntime/codeCli/configRender';
import { writeConfigFiles as writeConfigFilesTx } from '../../../../aiRuntime/codeCli/configWriter';
import { writeHermesConfigFiles } from '../../../../aiRuntime/codeCli/hermesDashboard/service';
import { LOCAL_LLM_PROVIDER_ID } from '../../../../../../shared/localLlm/contracts';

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

// info 配置写盘统一入口：Hermes 与 Dashboard 启停共用互斥锁，其余工具走全局写队列
export function persistConfigFiles(
  preset: CodeCliToolPreset,
  files: CliConfigWriteFile[],
): Promise<{ ok: true; path?: string } | { ok: false; message: string }> {
  if (preset.id === CodeCli.HERMES) return writeHermesConfigFiles(files);
  return enqueueWrite(() => writeConfigFilesTx(preset.id, files));
}

// info 安装互斥锁：同一工具并发安装/升级时排队执行，
// info 避免两个 npm install 并发写同一 prefix 互相踩踏（npm 自身锁冲突/状态机交错）
const installLocks = new Map<string, Promise<unknown>>();

/**
 * 在工具级安装锁内执行任务（后到者等待先到者完成后才执行）
 * info 锁链始终吞错，排队者不被前一个失败影响；仅当自身是链尾时清理，避免误删后续排队者的锁
 */
async function withInstallLock<T>(
  toolId: string,
  task: () => Promise<T>,
): Promise<T> {
  const prev = installLocks.get(toolId) ?? Promise.resolve();
  const run = prev.then(task, task);
  const tail = run.then(
    () => undefined,
    () => undefined,
  );
  installLocks.set(toolId, tail);
  try {
    return await run;
  } finally {
    if (installLocks.get(toolId) === tail) {
      installLocks.delete(toolId);
    }
  }
}

// info 是否处于安装/升级进行中（安装锁持有期间视为真实执行中，状态不可被判为中断残留）
export function isToolInstallInFlight(toolId: string): boolean {
  return installLocks.has(toolId);
}

// info 工具语义 provider 名（写入配置文件 provider key 段，与部署域无关；OpenClaw 不走配置写盘链路）
export const PROVIDER_NAME_BY_TOOL: Record<
  Exclude<CodeCli, CodeCli.OPENCLAW>,
  string
> = {
  [CodeCli.CLAUDE_CODE]: 'claude',
  [CodeCli.OPENAI_CODEX]: 'codex',
  [CodeCli.OPEN_CODE]: 'opencode',
  [CodeCli.ANTIGRAVITY_CLI]: 'antigravity',
  [CodeCli.QWEN_CODE]: 'qwen',
  [CodeCli.KIMI_CODE]: 'kimi',
  [CodeCli.PI]: 'pi',
  [CodeCli.HERMES]: 'hermes',
  [CodeCli.MINIMAX_CODE]: 'minimax',
  [CodeCli.QODER_CLI]: 'qoder',
  [CodeCli.GITHUB_COPILOT_CLI]: 'copilot',
  [CodeCli.DEEPSEEK_HARNESS]: 'deepseek',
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
    // info 本地 LLM 使用保留的显式分支，不读取云端账户与密钥，也不返回临时端点与令牌
    if (providerId === LOCAL_LLM_PROVIDER_ID) {
      return {
        apiKey: null,
        baseUrl: null,
        model: null,
        providerName: '本地 LLM',
      };
    }
    const providerService = getProviderService();
    if (!providerService) return null;
    let account = await providerService.getAccount(providerId);
    if (!account) {
      const accounts = await providerService.listAccounts();
      // info 精确 id 优先；vendorId 兜底仅在唯一匹配时采用，避免多账户共享 vendorId 时选错账户
      account = accounts.find((item) => item.id === providerId) ?? null;
      if (!account) {
        const vendorMatches = accounts.filter(
          (item) => item.vendorId === providerId,
        );
        if (vendorMatches.length === 1) account = vendorMatches[0];
      }
    }
    if (!account) return null;
    // info 密钥读取：yuanx store 优先；空时回退 OpenClaw auth-profiles
    // info （openclaw.json 种子账户的 key 由 gateway 托管在 auth-profiles，
    // info  从未写入 yuanx store，缺此回退会导致启用/启动误报"未配置 API Key"）
    const apiKey = (await getApiKey(account.id)) ?? (await getProviderApiKeyFromOpenClaw(account.id));
    // info 供应商多模型列表：去前缀去重并排除主模型，供 OpenCode/Pi builder 展开写入
    const primaryModel = stripModelProviderPrefix(
      account.model ?? '',
      account.id,
    );
    const fallbackModels = Array.from(
      new Set(
        (account.fallbackModels ?? [])
          .map((raw) => stripModelProviderPrefix(raw.trim(), account.id))
          .filter((raw) => raw && raw !== primaryModel),
      ),
    );
    return {
      apiKey: apiKey || null,
      baseUrl: account.baseUrl || null,
      model: account.model || null,
      providerName: account.label || account.id,
      apiProtocol: account.apiProtocol,
      headers: account.headers ?? undefined,
      fallbackModels,
    };
  } catch (error) {
    // info P2-4: 解析失败不能只吞错 — 记录错误便于排查 provider 配置/存储异常
    aiLogger.warn(
      `[codeCli] resolveProviderConfig 解析失败 providerId=${providerId}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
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
    const states = await BinaryPreferenceStore.getToolStates();
    pid = states[toolId]?.current ?? undefined;
  }
  return pid ? resolveProviderConfig(pid) : null;
}

// info 读取工具当前（或指定）供应商的 per-provider 配置块：
// info 能力开关（supportsImage/maxContext）与启动副指令的取数入口，
// info 与 resolveToolProvider（凭证解析）互补；存储不可用时返回 null（启动副指令按未配置处理）
export async function resolveProviderConfigBlock(
  toolId: string,
  providerId?: string,
): Promise<CliProviderConfig | null> {
  try {
    const states = await BinaryPreferenceStore.getToolStates();
    const state = states[toolId];
    const pid = providerId ?? state?.current ?? undefined;
    if (!pid) return null;
    return state?.providers?.[pid] ?? null;
  } catch (error) {
    // info 读取失败记录原因并降级为无配置块（不阻塞启动链路）
    aiLogger.warn(
      `[codeCli] resolveProviderConfigBlock 读取失败 toolId=${toolId}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    return null;
  }
}

// info 解析网关运行时（懒加载避免循环依赖），返回网关地址/key
export async function resolveGatewayRuntime(): Promise<{
  baseUrl: string;
  apiKey: string;
} | null> {
  try {
    const { resolveApiGatewayRuntime } =
      await import('../../../../aiRuntime/gateway/runtimeResolver');
    return await resolveApiGatewayRuntime();
  } catch (error) {
    // info P2-4: 网关运行时解析失败记录原因（懒加载/配置缺失均可能），避免静默降级
    aiLogger.warn(
      `[codeCli] resolveGatewayRuntime 解析失败: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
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
  // info 网关地址走统一格式化函数：供应商标识含冒号时抛错，
  // info 避免产出无法回拆的地址导致启动后路由到错误供应商（与写盘路径保持一致）
  const finalModel = model ? formatGatewayModelId(providerId, model) : null;
  return {
    apiKey: gatewayRuntime.apiKey,
    baseUrl: gatewayRuntime.baseUrl,
    model: finalModel,
    providerName: resolved.providerName,
    // info 网关按供应商协议转发，协议需保留用于 npm/pi api 推导
    apiProtocol: resolved.apiProtocol,
    // info 保留备用模型：网关模式下写盘路径仍需展开多模型（writeConfig 网关分支转地址格式）
    fallbackModels: resolved.fallbackModels,
  };
}

// info 构建启动环境变量（平台受管开关 + 已解析凭证按工具语义注入，面板所选模型优先）
// info key 与 baseUrl 独立判断：网关模式下 key 可能为空，仅注入 baseUrl 亦可用
export function buildLaunchEnv(
  preset: CodeCliToolPreset | null,
  resolved: ResolvedProviderConfig | null,
  modelOverride?: string,
): Record<string, string> {
  const env: Record<string, string> = {};
  // info 自定义工具无 preset：不注入 provider 凭证/平台开关，返回空 env（null 短路避免 preset.id 崩溃）
  if (!preset) return env;
  if (preset.id === CodeCli.OPEN_CODE) env.OPENCODE_DISABLE_AUTOUPDATE = 'true';
  // info 禁用 Claude Code 自动更新：版本由本应用 mise 托管统一更新，
  // info 避免用户运行中 exe 被占用时自动更新改名 .old 后中断导致工具不可用
  if (preset.id === CodeCli.CLAUDE_CODE) {
    env.DISABLE_AUTOUPDATER = '1';
    // info 自定义模型名（如 deepseek-v4-flash）不被 Claude Code 识别时会强制按 200k 窗口 auto-compact，
    // info 关闭未知模型窗口强制，恢复等待 API 返回真实上下文窗口的行为
    env.CLAUDE_CODE_DISABLE_UNKNOWN_MODEL_WINDOW_ENFORCEMENT = '1';
  }
  if (!resolved) return env;
  const model = modelOverride ?? resolved.model ?? '';
  switch (preset.id) {
    case CodeCli.CLAUDE_CODE:
      if (resolved.apiKey) env.ANTHROPIC_AUTH_TOKEN = resolved.apiKey;
      // info 与配置写入一致：Claude 二进制自行追加 /v1/messages，启动 env 同样去掉末尾 /v1
      if (resolved.baseUrl)
        env.ANTHROPIC_BASE_URL = withoutTrailingApiVersion(resolved.baseUrl);
      if (model) {
        env.ANTHROPIC_MODEL = model;
        // info 自定义模型加入 SDK 可选模型列表，避免 adapter 对未知模型发起 5s 探针校验导致启动超时
        env.ANTHROPIC_CUSTOM_MODEL_OPTION = model;
      }
      break;
    case CodeCli.OPENAI_CODEX:
      if (resolved.apiKey) env.OPENAI_API_KEY = resolved.apiKey;
      break;
    case CodeCli.ANTIGRAVITY_CLI:
      if (resolved.apiKey) env.GEMINI_API_KEY = resolved.apiKey;
      // info 与配置写入一致：@google/genai 自行追加 /v1beta，启动 env 去掉末尾版本段
      if (resolved.baseUrl)
        env.GOOGLE_GEMINI_BASE_URL = withoutTrailingApiVersion(
          resolved.baseUrl,
        );
      break;
    case CodeCli.QWEN_CODE:
      if (resolved.apiKey) env[QWEN_API_KEY_ENV] = resolved.apiKey;
      break;
    default:
      break;
  }
  return env;
}

// info 落库安装状态：保存失败（磁盘满等）时回退 error 状态再保存一次，避免 installStatus 永久卡在 installing/updating
// info 在写队列内读取最新 states，避免旧快照覆盖其他并发写操作
// info options 传参（避免位置参数膨胀）：version=安装槽版本；reportedVersion=二进制自报版本；errorMessage=失败原因
export async function saveInstallStatus(
  toolId: string,
  status: InstallStatus,
  options?: { version?: string; reportedVersion?: string; errorMessage?: string },
): Promise<boolean> {
  return enqueueWrite(async () => {
    const states = await BinaryPreferenceStore.getToolStates();
    const prev = states[toolId] ?? createEmptyState();
    const next: CodeCliToolState = { ...prev, installStatus: status };
    if (options?.version !== undefined) {
      next.version = options.version;
    }
    // info 二进制自报版本：新安装未取到自报版本时清空旧值（避免旧探测结果误判为版本不符）
    if (options?.reportedVersion !== undefined) {
      next.reportedVersion = options.reportedVersion;
    } else if (status === 'installed') {
      delete next.reportedVersion;
    }
    // info 持久化安装失败原因：进入 error 时记录 message，其余状态清空历史错误
    if (options?.errorMessage !== undefined) {
      next.installError = options.errorMessage;
    } else if (status !== 'error') {
      next.installError = undefined;
    }
    try {
      await BinaryPreferenceStore.setToolState(toolId, next);
      return true;
    } catch {
      // info 保存失败：回退 error 状态后重试保存一次，保证状态机闭合
      next.installStatus = 'error';
      try {
        await BinaryPreferenceStore.setToolState(toolId, next);
        return false;
      } catch {
        // info 磁盘持续不可写，放弃兜底交由上层感知失败
        return false;
      }
    }
  });
}

// info 安装编排：标记中间态 → 安装 → 落库（安装与升级共用）
// info 仅状态落库进入写队列，安装（最长 15min）不持有写队列，避免阻塞其他配置写操作
// info targetVersion：定向安装版本（升级/重试时保留原目标），未指定则 latest
// info name 通用化：preset 传 preset.id，自定义工具传 customDef.name（均按 name 委托 BinaryManager）
export async function runPackageInstall(
  name: string,
  pendingStatus: 'installing' | 'updating',
  targetVersion?: string,
): Promise<{ ok: boolean; message?: string; version?: string; reportedVersion?: string }> {
  // info P1-4: 同工具安装/升级互斥 — 并发点击安装时排队执行，避免 npm 并发写 prefix 与状态机交错
  return withInstallLock(name, async () => {
    if (!(await saveInstallStatus(name, pendingStatus))) {
      return { ok: false, message: '保存安装状态失败，请检查磁盘空间' };
    }
    // info 按 pendingStatus 分流：installing → installTool；updating → upgradeTool（显式 target 时其内建 mise prune 清理旧版本）
    const install =
      pendingStatus === 'updating'
        ? targetVersion
          ? await BinaryManager.upgradeTool(name, { targetVersion })
          : await BinaryManager.upgradeTool(name)
        : targetVersion
          ? await BinaryManager.installTool(name, { targetVersion })
          : await BinaryManager.installTool(name);
    if (!install.ok) {
      // info 持久化失败原因（重启后错误行仍在，failed operation 可见）
      await saveInstallStatus(name, 'error', { errorMessage: install.message });
      return { ok: false, message: install.message };
    }
    // info 版本取 installTool 返回值：其内建 afterFact 复验已保证 requested 命中（applied），
    // info 无 version 为已装 no-op（磁盘已装且无 target），亦视为就绪放行
    if (
      !(await saveInstallStatus(name, 'installed', {
        version: install.version,
        reportedVersion: install.reportedVersion,
      }))
    ) {
      return { ok: false, message: '安装成功但保存状态失败，请检查磁盘空间' };
    }
    return {
      ok: true,
      version: install.version,
      ...(install.reportedVersion ? { reportedVersion: install.reportedVersion } : {}),
    };
  });
}

// info 非安装型来源探测：识别工具当前安装来源（托管/系统/未装），不触发安装
// info 语义与 ensureToolInstalled 的来源判定保持一致（磁盘事实源 → store 兜底 → 系统 PATH 探测）
// info 供终端内启动（buildCodeCliTerminalOrder）等只读场景复用，避免启动构建命令时触发安装
export async function detectToolSource(
  name: string,
  executable?: string,
): Promise<'managed' | 'system' | null> {
  let version: string | null | undefined;
  try {
    // info 实时托管版本查询（mise ls --json），磁盘是事实源
    version = await BinaryManager.getInstalledVersion(name);
  } catch {
    version = undefined;
  }
  // info 已装（实时探测到版本）→ 托管
  if (version) return 'managed';
  // info 探测异常（undefined）但 store 记录已装：按持久化状态兜底判定托管
  if (version === undefined) {
    const states = await BinaryPreferenceStore.getToolStates();
    if (states[name]?.installStatus === 'installed') return 'managed';
  }
  // info 系统 PATH 命中（排除自家前缀）→ 系统
  const sysPath = await probeSystemExecutable(executable ?? name);
  if (sysPath) return 'system';
  // info 均未命中 → 未装
  return null;
}

// info 懒安装前置校验：启动前探测磁盘可执行文件，未装则自动安装（磁盘是事实源）
// info 返回 source 标注命中来源：托管安装（隔离目录/自动安装）为 managed，系统 PATH 命中为 system
// info 命中 system 时同步返回 systemPath（系统可执行文件绝对路径），供启动侧直接按绝对路径拉起：
// info npm 全局安装的系统 CLI 产物为 .cmd/.bat shim，按裸名强制补 .exe 会因扩展名不匹配无法解析
// info 优先级：托管安装优先于系统 PATH（双装时启动托管版）
// info 严格 null 视为未装触发安装；探测异常（undefined/throw）时按 store 状态兜底，installed 不阻塞、其余触发安装
// info name 通用化：preset 传 preset.id + preset.executable；自定义工具传 customDef.name（executable fallback = name）
export async function ensureToolInstalled(
  name: string,
  executable?: string,
): Promise<{
  ok: boolean;
  message?: string;
  source: 'managed' | 'system';
  systemPath?: string;
}> {
  let version: string | null | undefined;
  try {
    // info 版本判断改用 BinaryManager.getInstalledVersion：内部走 mise ls --json 实时事实查询，
    // info 不再依赖持久化版本做决策（磁盘是事实源）
    version = await BinaryManager.getInstalledVersion(name);
  } catch {
    version = undefined;
  }
  // info 已装（实时探测到版本）或探测异常但 store 记录已装：直接放行（隔离安装 → 托管）
  if (version) return { ok: true, source: 'managed' };
  if (version === undefined) {
    const states = await BinaryPreferenceStore.getToolStates();
    if (states[name]?.installStatus === 'installed')
      return { ok: true, source: 'managed' };
  }
  // info 未装：系统 PATH 已有安装时放行并回填来源与绝对路径，避免启动前再装一份（External-satisfied no-op）
  const sysPath = await probeSystemExecutable(executable ?? name);
  if (sysPath) {
    await saveInstallStatus(name, 'installed-system');
    return { ok: true, source: 'system', systemPath: sysPath };
  }
  // info 未装：走既有安装编排（互斥锁 + 状态机），产物为托管安装
  const result = await runPackageInstall(name, 'installing');
  if (result.ok) {
    return { ok: true, source: 'managed' };
  }
  // info 安装失败：ok=false 时 source 无实际语义，补全类型占位
  return { ok: false, message: `安装失败：${result.message ?? '未知错误'}`, source: 'managed' };
}

// info 掩码 API Key（保留前 4 后 4 位，防止经局域网/HTTP 明文下发完整密钥）
export function maskApiKey(apiKey: string): string {
  if (apiKey.length <= 8) return '****';
  return `${apiKey.slice(0, 4)}****${apiKey.slice(-4)}`;
}
