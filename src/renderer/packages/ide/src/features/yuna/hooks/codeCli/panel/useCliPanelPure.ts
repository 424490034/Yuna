// info 编码 CLI 面板纯函数集（工具状态读取 / 元信息与分类派生 / 供应商摘要 / 启动模型选项）
// info 合并旧 useCliDerived + useProviderSummaries + utils 的可测试纯逻辑（versionCard 拆分至 panel/versionCard.ts）
import {
  CLI_API_GATEWAY_PROVIDER_ID,
  CLI_OWN_LOGIN_PROVIDER_ID,
  CodeCli,
  GATEWAY_CAPABLE_CLI_TOOLS,
  LOGIN_CAPABLE_CLI_TOOLS,
  PROVIDERLESS_CLI_TOOLS,
} from '../../../../../../../../../shared/types/codeCli';
import type {
  CliProviderConfig,
  CodeCliConfigs,
  CodeCliToolState,
} from '../../../../../../../../../shared/types/codeCli';
import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../../../../../../shared/data/presets/codeCliTools';
import type { ProviderAccount } from '../../../types/codeCli';
import type { TFunction } from '../../../i18n/types';
import { CLI_TOOLS } from '../../../components/settings/codeCli/cliTools';
import type { CodeToolMeta } from '../types';

// info 空工具状态（installStatus 为必填字段，默认未安装）
export const EMPTY_TOOL_STATE: CodeCliToolState = {
  providers: {},
  current: null,
  installStatus: 'not-installed',
};

// info 剥离模型目录 id 的 provider 前缀（"anthropic/claude-sonnet-4-5" → "claude-sonnet-4-5"）
// info 模型目录 id 为 provider/model 完整格式，写盘/启动需裸模型名（与 provider-service 相同剥离）
export function stripModelPrefix(modelId: string, providerId: string): string {
  const prefix = `${providerId}/`;
  return modelId.startsWith(prefix) ? modelId.slice(prefix.length) : modelId;
}

// info 读取工具状态（legacy '' sentinel 归一化：读时把空串 modelId 归一为 null，写时自愈）
export function readToolState(
  toolId: string,
  configs: CodeCliConfigs,
): CodeCliToolState {
  // info CodeCliConfigs 键已放宽 string，直接索引
  const state = configs[toolId] ?? EMPTY_TOOL_STATE;
  // info 命中旧版空串 modelId 的 provider id 列表
  const legacyIds = Object.keys(state.providers).filter(
    (id) => (state.providers[id].modelId as string) === '',
  );
  // info 无 legacy 数据直接返回原状态
  if (legacyIds.length === 0) return state;
  // info 复制 providers 并把空串 modelId 归一为 null
  const providers = { ...state.providers };
  for (const id of legacyIds) {
    providers[id] = { ...providers[id], modelId: null };
  }
  return { ...state, providers };
}

// info 解析工具元信息（内置工具查 CLI_TOOLS；自定义工具构造通用 meta，无品牌图标）
export function resolveActiveMeta(toolId: string): CodeToolMeta {
  // info 内置工具命中条目
  const tool = CLI_TOOLS.find((candidate) => candidate.value === toolId);
  if (tool) return { id: tool.value, label: tool.label, icon: tool.icon };
  // info 自定义工具：id/label = 工具名，无品牌图标（侧栏/版本卡兜底图标展示）
  return { id: toolId, label: toolId, icon: null };
}

// info 工具分类标记集合（按 toolId 一次性派生全部布尔标记，避免多处重复判断）
export interface ToolFlags {
  // info 是否 OpenClaw 工具（gateway 快捷卡片，不走安装/版本/供应商链路）
  isOpenClawTool: boolean;
  // info 是否自定义工具（非 preset 即自定义；DSH 等 preset 命中为 false）
  isCustomTool: boolean;
  // info 是否 provider-less 工具（Qoder/Copilot 或自定义工具，跳过 provider/model 校验）
  isProviderless: boolean;
  // info 是否 DeepSeek Harness 工具（托管 Web 服务）
  isDeepSeekHarnessTool: boolean;
  // info 是否 Hermes 工具（Dashboard 托管服务）
  isHermesTool: boolean;
  // info 是否展示 own-login 虚拟条目（Claude 等 CLI 自身登录）
  showOwnLoginCard: boolean;
  // info 是否展示本地网关虚拟条目
  showGatewayCard: boolean;
}

// info 派生工具分类标记
export function deriveToolFlags(toolId: string): ToolFlags {
  // info 是否 OpenClaw 工具
  const isOpenClawTool = toolId === CodeCli.OPENCLAW;
  // info 是否自定义工具（非 preset 即自定义）
  const isCustomTool = !isOpenClawTool && !CODE_CLI_TOOL_PRESET_MAP[toolId as CodeCli];
  return {
    isOpenClawTool,
    isCustomTool,
    isProviderless: PROVIDERLESS_CLI_TOOLS.has(toolId) || isCustomTool,
    isDeepSeekHarnessTool: toolId === CodeCli.DEEPSEEK_HARNESS,
    isHermesTool: toolId === CodeCli.HERMES,
    showOwnLoginCard: LOGIN_CAPABLE_CLI_TOOLS.has(toolId),
    showGatewayCard: GATEWAY_CAPABLE_CLI_TOOLS.has(toolId),
  };
}

// info 供应商/模型展示名称解析函数签名（来自 useConfigMetadata）
export type ProviderMetaResolver = (
  provider: ProviderAccount,
  providerConfig?: CliProviderConfig,
) => { providerName: string; modelName: string | undefined };

// info 供应商摘要构建入参集合（对象入参：configs/accounts/名称解析/t 翻译函数）
export interface BuildProviderSummariesInput {
  // info 全量 per-tool 配置
  configs: CodeCliConfigs;
  // info 供应商账户列表
  accounts: ProviderAccount[];
  // info 供应商/模型展示名称解析函数
  resolveProviderMeta: ProviderMetaResolver;
  // info i18n 翻译函数（虚拟条目摘要可见文案）
  t: TFunction;
}

// info 构建全部内置工具的供应商摘要（Sidebar 展示 providerName / modelName）
export function buildProviderSummaries(input: BuildProviderSummariesInput): Record<string, string> {
  const { configs, accounts, resolveProviderMeta, t } = input;
  // info 按工具逐一生成摘要
  const next: Record<string, string> = {};
  for (const tool of CLI_TOOLS) {
    const toolState = readToolState(tool.value, configs);
    const providerId = toolState.current;
    // info 未启用供应商的工具无摘要
    if (!providerId) continue;
    // info own-login 虚拟条目摘要
    if (providerId === CLI_OWN_LOGIN_PROVIDER_ID) {
      next[tool.value] = t('settings.codeCli.panel.summaryOwnLogin');
      continue;
    }
    const provider = accounts.find((account) => account.id === providerId);
    // info 网关虚拟条目摘要（本地网关 / 模型名）；其余不在账户列表的 provider 视为已删除
    if (!provider) {
      if (providerId === CLI_API_GATEWAY_PROVIDER_ID) {
        const gatewayModel = toolState.providers[providerId]?.modelId;
        next[tool.value] = gatewayModel
          ? t('settings.codeCli.panel.summaryGatewayWithModel', { model: gatewayModel })
          : t('settings.codeCli.panel.summaryGateway');
      } else {
        next[tool.value] = t('settings.codeCli.panel.summaryProviderDeleted');
      }
      continue;
    }
    const meta = resolveProviderMeta(provider, toolState.providers[providerId]);
    next[tool.value] = meta.modelName
      ? `${meta.providerName} / ${meta.modelName}`
      : meta.providerName;
  }
  return next;
}

// info 构建启动对话框可选模型（当前 provider 配置的主模型 + 备用模型，构造完整 id 并去重）
export function buildLaunchModelOptions(
  provider: ProviderAccount | null,
): { id: string; name: string }[] {
  // info 未启用供应商时无可选模型
  if (!provider) return [];
  // info 去重集合与结果列表
  const seen = new Set<string>();
  const options: { id: string; name: string }[] = [];
  for (const rawModel of [provider.model, ...(provider.fallbackModels ?? [])]) {
    const model = rawModel?.trim();
    if (!model) continue;
    const bare = stripModelPrefix(model, provider.id);
    if (!bare || seen.has(bare)) continue;
    seen.add(bare);
    options.push({ id: `${provider.id}/${bare}`, name: bare });
  }
  return options;
}
