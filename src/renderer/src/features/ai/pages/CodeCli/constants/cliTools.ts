// info 编码 CLI 工具常量定义
// info 12 个工具（含 OpenClaw 快捷卡片，不走二进制安装链路），label 为中文文案，图标使用 @lobehub/icons 品牌图标
import {
  ClaudeCode,
  Codex,
  Antigravity,
  OpenCode,
  Qwen,
  Kimi,
  Qoder,
  GithubCopilot,
  Pi,
  DeepSeek,
  OpenClaw,
  HermesAgent,
  Minimax,
} from '@lobehub/icons';
import { ToolOutlined } from '@ant-design/icons';
import {
  CodeCli,
  PROVIDERLESS_CLI_TOOLS,
} from '../../../../../../../shared/types/codeCli';
import type { ProviderAccount } from '../../../../openclaw/lib/providers';
import type { CliToolOption } from '../types';

// info 自定义工具通用图标（侧栏/版本卡兜底展示，无品牌图标时复用）
export const CUSTOM_TOOL_ICON = ToolOutlined;

// info 工具 ID 列表（hooks 批量遍历用；OpenClaw 不走 npm 版本查询/安装链路，不纳入）
// info 类型放宽 readonly string[]：useCliPanel 动态并入自定义工具名
export const CLI_TOOL_IDS: readonly string[] = [
  CodeCli.CLAUDE_CODE,
  CodeCli.OPENAI_CODEX,
  CodeCli.ANTIGRAVITY_CLI,
  CodeCli.OPEN_CODE,
  CodeCli.QWEN_CODE,
  CodeCli.KIMI_CODE,
  CodeCli.QODER_CLI,
  CodeCli.GITHUB_COPILOT_CLI,
  CodeCli.PI,
  CodeCli.HERMES,
  CodeCli.MINIMAX_CODE,
  CodeCli.DEEPSEEK_HARNESS,
];

// info 13 个工具选项（value / 中文 label / 图标）
export const CLI_TOOLS: readonly CliToolOption[] = [
  { value: CodeCli.CLAUDE_CODE, label: 'Claude Code', icon: ClaudeCode },
  { value: CodeCli.OPENAI_CODEX, label: 'OpenAI Codex', icon: Codex },
  { value: CodeCli.ANTIGRAVITY_CLI, label: 'Antigravity CLI', icon: Antigravity },
  { value: CodeCli.OPEN_CODE, label: 'OpenCode', icon: OpenCode },
  { value: CodeCli.QWEN_CODE, label: 'Qwen Code', icon: Qwen },
  { value: CodeCli.KIMI_CODE, label: 'Kimi Code', icon: Kimi },
  { value: CodeCli.QODER_CLI, label: 'Qoder CLI', icon: Qoder },
  {
    value: CodeCli.GITHUB_COPILOT_CLI,
    label: 'GitHub Copilot CLI',
    icon: GithubCopilot,
  },
  { value: CodeCli.PI, label: 'Pi', icon: Pi },
  { value: CodeCli.HERMES, label: 'Hermes', icon: HermesAgent },
  { value: CodeCli.MINIMAX_CODE, label: 'MiniMax Code', icon: Minimax },
  {
    value: CodeCli.DEEPSEEK_HARNESS,
    label: 'DeepSeek Harness',
    icon: DeepSeek,
  },
  { value: CodeCli.OPENCLAW, label: 'OpenClaw', icon: OpenClaw },
];

// info 重新导出 provider-less 工具集合（Qoder/Copilot，CLI 内手动登录，无模型选择）
export { PROVIDERLESS_CLI_TOOLS };

// info 工具 → 所需协议说明（无匹配供应商时的空态引导文案）
// info 与上方 CLI_TOOL_PROVIDER_MAP 过滤条件一一对应
export const CLI_TOOL_PROTOCOL_REQUIREMENT: Record<string, string> = {
  [CodeCli.CLAUDE_CODE]:
    '缺少 Anthropic 兼容协议（anthropic-messages）的模型供应商',
  [CodeCli.OPENAI_CODEX]:
    '缺少 OpenAI Responses 协议（openai-responses）的模型供应商',
  [CodeCli.ANTIGRAVITY_CLI]: '缺少 Google Gemini 协议或兼容聚合商的模型供应商',
  [CodeCli.OPEN_CODE]: '缺少 Anthropic、OpenAI 或 Gemini 兼容协议的模型供应商',
  [CodeCli.QWEN_CODE]:
    '缺少 OpenAI 兼容协议（openai-completions / openai-responses）的模型供应商',
  [CodeCli.KIMI_CODE]:
    '缺少 OpenAI 兼容协议（openai-completions / openai-responses）的模型供应商',
  [CodeCli.PI]: '缺少 Anthropic、OpenAI 或 Gemini 兼容协议的模型供应商',
  [CodeCli.HERMES]: '缺少 Anthropic 或 OpenAI 兼容协议的模型供应商',
  [CodeCli.MINIMAX_CODE]: '缺少 Anthropic 或 OpenAI 兼容协议的模型供应商',
  [CodeCli.DEEPSEEK_HARNESS]: '缺少 Anthropic 或 OpenAI 兼容协议的模型供应商',
};

// info 协议兼容判断（与后端 configBuilders 注入逻辑保持一致）
const hasAnthropic = (p: ProviderAccount): boolean =>
  p.apiProtocol === 'anthropic-messages';
const hasChat = (p: ProviderAccount): boolean =>
  p.apiProtocol === 'openai-completions';
const hasResponses = (p: ProviderAccount): boolean =>
  p.apiProtocol === 'openai-responses';
const hasOpenAILike = (p: ProviderAccount): boolean =>
  hasChat(p) || hasResponses(p);
// info 提供原生 gemini 端点的聚合商 vendorId 集合
const GEMINI_AGGREGATOR_VENDOR_IDS = new Set([
  'aihubmix',
  'dmxapi',
  'new-api',
  'cherryin',
]);
// info gemini 支持判定：原生协议直连 + google 官方 + 聚合商提供的 gemini 端点
const hasGemini = (p: ProviderAccount): boolean =>
  p.apiProtocol === 'google-gemini' ||
  p.vendorId === 'google' ||
  GEMINI_AGGREGATOR_VENDOR_IDS.has(p.vendorId);

/**
 * 工具 → 可用供应商过滤映射（基于 apiProtocol 判断）
 * - Claude Code: 注入读取 anthropic-messages 端点
 * - OpenAI Codex: 仅 openai-responses（Codex 二进制已拒绝 chat wire_api）
 * - OpenCode: anthropic 或 openai 兼容端点
 * - Antigravity CLI: google 官方或 gemini 协议账户（baseUrl 由 vendor 元数据/端点推导）
 * - Qwen Code / Kimi Code: openai 兼容端点
 * - Pi: anthropic 或 openai 兼容端点
 * - DeepSeek Harness: anthropic 或 openai 兼容端点 + 可注入凭据（api_key/local；OAuth 已由 useConfigMetadata 全局过滤）
 * - Hermes: anthropic 或 openai 兼容端点 + 可注入凭据（api_key/local；OAuth 已由 useConfigMetadata 全局过滤）
 * - Qoder / Copilot: provider-less（CLI 内登录）
 */
export const CLI_TOOL_PROVIDER_MAP: Record<
  string,
  (providers: ProviderAccount[]) => ProviderAccount[]
> = {
  [CodeCli.CLAUDE_CODE]: (providers) => providers.filter(hasAnthropic),
  [CodeCli.OPENAI_CODEX]: (providers) => providers.filter(hasResponses),
  [CodeCli.OPEN_CODE]: (providers) =>
    providers.filter(
      (p) => hasAnthropic(p) || hasOpenAILike(p) || hasGemini(p),
    ),
  [CodeCli.ANTIGRAVITY_CLI]: (providers) => providers.filter(hasGemini),
  [CodeCli.QWEN_CODE]: (providers) => providers.filter(hasOpenAILike),
  [CodeCli.KIMI_CODE]: (providers) => providers.filter(hasOpenAILike),
  [CodeCli.QODER_CLI]: () => [],
  [CodeCli.GITHUB_COPILOT_CLI]: () => [],
  [CodeCli.PI]: (providers) =>
    providers.filter(
      (p) => hasAnthropic(p) || hasOpenAILike(p) || hasGemini(p),
    ),
  // info Hermes：与 DSH 同形（anthropic/openai 兼容 + 可注入凭据）
  [CodeCli.HERMES]: (providers) =>
    providers.filter(
      (p) =>
        (hasAnthropic(p) || hasOpenAILike(p)) &&
        (p.authMode === 'api_key' || p.authMode === 'local'),
    ),
  [CodeCli.DEEPSEEK_HARNESS]: (providers) =>
    providers.filter(
      (p) =>
        (hasAnthropic(p) || hasOpenAILike(p)) &&
        (p.authMode === 'api_key' || p.authMode === 'local'),
    ),
  // info MiniMax Code：anthropic / openai 兼容端点（可注入凭据）
  [CodeCli.MINIMAX_CODE]: (providers) =>
    providers.filter((p) => hasAnthropic(p) || hasOpenAILike(p)),
  // info OpenClaw：gateway 由独立服务管理，不接入供应商列表
  [CodeCli.OPENCLAW]: () => [],
};
