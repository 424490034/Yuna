// info 编码 CLI 工具共享类型定义
// info 与 cherry-studio 的 src/shared/types/codeCli.ts 对齐
// info 定义 Code CLI 工具枚举、终端类型等跨进程契约类型

// info 编码 CLI 工具枚举（含 OpenClaw 快捷卡片；OpenClaw 不走二进制安装/配置写盘链路）
export enum CodeCli {
  CLAUDE_CODE = 'claude-code',
  OPENAI_CODEX = 'openai-codex',
  OPEN_CODE = 'opencode',
  GEMINI_CLI = 'gemini-cli',
  QWEN_CODE = 'qwen-code',
  KIMI_CODE = 'kimi-code',
  QODER_CLI = 'qoder-cli',
  GITHUB_COPILOT_CLI = 'github-copilot-cli',
  PI = 'pi',
  HERMES = 'hermes',
  DEEPSEEK_HARNESS = 'deepseek-harness',
  OPENCLAW = 'openclaw',
}

// info 工具 ID 类型
export type CodeCliId = CodeCli;

// info 工具 preset（对齐原版 CODE_CLI_TOOL_PRESETS，9 项，含中文展示信息与模型协议）
export interface CodeCliToolPreset {
  id: CodeCliId;
  name: string;
  description: string;
  executable: string;
  packageName: string;
  // info mise 安装后端：registry（aqua 原生二进制）、npm（npm 包）或 pipx（uv 安装 Python 包）
  // info npm 后端不执行 postinstall，claude-code 等需下载原生二进制的包必须走 registry（对齐原版）
  install: 'registry' | 'npm' | 'pipx';
  // info mise 安装 recipe 工具 spec（npm 后端为 npm:<pkg>，registry 后端为可执行名）
  miseTool: string;
  // info 模型协议：anthropic-messages / openai-responses / chat / gemini；provider-less 工具为 null
  modelProtocol: 'anthropic-messages' | 'openai-responses' | 'chat' | 'gemini' | null;
  // info 启动方式：terminal 目录型终端 CLI（在项目目录终端运行）｜web 托管型（启动 Web 服务打开网页操作，无项目目录启动概念）
  launchKind: 'terminal' | 'web';
  // info provider-less 工具的手动登录引导文案
  loginHint?: string;
  // info mise 安装是否启用预发布版本（DSH 需 MISE_PRERELEASES=1 --minimum-release-age 0s）
  misePrerelease?: boolean;
  // info mise 安装是否启用 npm shell-out（DSH 需 MISE_NPM_SHELL_OUT=1 + MISE_NPM_PACKAGE_MANAGER=npm）
  miseNpmShellOut?: boolean;
  // info npm 后端装 wrapper 后需补装平台原生二进制的包（如 claude-code）：
  // info npm 后端强制 --ignore-scripts=true 跳过 postinstall，wrapper 的 bin 为 stub，
  // info 安装完成后从 npm registry 下载平台二进制包（npmmirror 可达）解压覆盖，绕开 GCS 慢源
  npmNativeBinary?: boolean;
}

// info 工具定义（除派生字段 miseTool 外），pipx extras 由推导消费后不落入 preset
export type CodeCliToolDefinition = Omit<CodeCliToolPreset, 'miseTool'> & {
  // info pipx 安装所需 extras（如 hermes 的 web 内置能力）
  pipxExtras?: readonly string[];
};

// info per-provider 配置（对齐原版 CliProviderConfig）
export interface CliProviderConfig {
  modelId: string | null;
  config?: Record<string, unknown>;
  sortIndex?: number;
}

// ====== DeepSeek Harness（DSH）专属类型 ======

// info DSH Agent 预设枚举（配置写入 ~/.dsh/settings.yaml 的 agent-presets.default）
export const DEEPSEEK_HARNESS_AGENT_PRESETS = [
  'inherit',
  'standard',
  'code',
  'minimal',
] as const;
export type DeepSeekHarnessAgentPreset = (typeof DEEPSEEK_HARNESS_AGENT_PRESETS)[number];

// info DSH 权限模式枚举（映射 DSH_PERMISSION_MODE 环境变量）
export const DEEPSEEK_HARNESS_PERMISSION_MODES = [
  'read-only',
  'workspace-write',
  'danger-full-access',
] as const;
export type DeepSeekHarnessPermissionMode = (typeof DEEPSEEK_HARNESS_PERMISSION_MODES)[number];

// info DSH 运行设置（随 provider 存于 CliProviderConfig.config）
export interface DeepSeekHarnessSettings {
  agentPreset: DeepSeekHarnessAgentPreset;
  permissionMode: DeepSeekHarnessPermissionMode;
}

// info DSH 默认设置（对齐原版默认值）
export const DEFAULT_DEEPSEEK_HARNESS_SETTINGS: DeepSeekHarnessSettings = {
  agentPreset: 'inherit',
  permissionMode: 'workspace-write',
};

// info 校验 + 归一化 DSH 设置（非法值回退默认，保证写盘安全）
export function normalizeDeepSeekHarnessSettings(
  value: unknown,
): DeepSeekHarnessSettings {
  const source = (value ?? {}) as Partial<DeepSeekHarnessSettings>;
  return {
    agentPreset: isDeepSeekHarnessAgentPreset(source.agentPreset)
      ? source.agentPreset
      : DEFAULT_DEEPSEEK_HARNESS_SETTINGS.agentPreset,
    permissionMode: isDeepSeekHarnessPermissionMode(source.permissionMode)
      ? source.permissionMode
      : DEFAULT_DEEPSEEK_HARNESS_SETTINGS.permissionMode,
  };
}

// info DSH 状态枚举（运行状态机，对齐原版 useDeepSeekHarnessController）
export type DeepSeekHarnessStatus = 'stopped' | 'starting' | 'running' | 'error';

// info DSH 启动模式（direct：直连供应商端点；gateway：经由本地 API 网关转发）
export type DeepSeekHarnessLaunchMode = 'direct' | 'gateway';

// info DSH 启动入参
export interface DeepSeekHarnessStartInput {
  mode: DeepSeekHarnessLaunchMode;
  // info 模型目录完整 id（provider/model），后端解析 provider + 剥离前缀
  uniqueModelId: string;
  agentPreset?: DeepSeekHarnessAgentPreset;
  permissionMode?: DeepSeekHarnessPermissionMode;
  // info 可选工作区目录：给定时以该目录作为 dsh web 的启动 cwd（项目目录作 DSH 工作区）
  workspaceDir?: string;
}

// info DSH 状态查询结果
export interface DeepSeekHarnessStatusResult {
  status: DeepSeekHarnessStatus;
  url?: string;
}

function isDeepSeekHarnessAgentPreset(value: unknown): value is DeepSeekHarnessAgentPreset {
  return (
    typeof value === 'string' &&
    (DEEPSEEK_HARNESS_AGENT_PRESETS as readonly string[]).includes(value)
  );
}

function isDeepSeekHarnessPermissionMode(value: unknown): value is DeepSeekHarnessPermissionMode {
  return (
    typeof value === 'string' &&
    (DEEPSEEK_HARNESS_PERMISSION_MODES as readonly string[]).includes(value)
  );
}

// ====== Hermes（Dashboard 托管）专属类型 ======

// info Hermes 状态枚举（运行状态机，对齐原版 Hermes Dashboard 控制器）
export type HermesDashboardStatus = 'stopped' | 'starting' | 'running' | 'error';

// info Hermes 启动失败原因枚举
export type HermesDashboardStartFailureReason =
  | 'not_installed'
  | 'dashboard_dependencies_missing'
  | 'cancelled'
  | 'startup_failed';

// info Hermes 启动结果（成功返回 dashboard URL，失败返回原因与消息）
export type HermesDashboardStartResult =
  | { success: true; url: string }
  | { success: false; reason: HermesDashboardStartFailureReason; message: string };

// info Hermes 状态查询结果
export interface HermesDashboardStatusResult {
  status: HermesDashboardStatus;
  url?: string;
}

// info 工具安装状态
// info installed-system：系统 PATH 已有安装（面板识别但不托管，不参与升级/卸载）
export type InstallStatus =
  | 'not-installed'
  | 'installing'
  | 'installed'
  | 'installed-system'
  | 'updating'
  | 'error';

// info per-tool 状态（对齐原版 CodeCliToolState）
export interface CodeCliToolState {
  providers: Record<string, CliProviderConfig>;
  current: string | null;
  terminal?: string;
  directory?: string;
  version?: string;
  latestVersion?: string;
  installStatus: InstallStatus;
  // info 安装失败错误消息（持久化，重启/刷新后失败原因仍可见）
  installError?: string;
}

// info 连接对账结果（matches 为 null 表示无对账意义：无当前供应商 / own-login / 非文件配置工具）
export interface CliConnectionAuditResult {
  matches: boolean | null;
  // info 面板当前所选连接（网关模式 model 为地址格式）
  current?: { providerId: string; model: string; gateway: boolean };
  // info 磁盘实际连接（null 表示磁盘无该字段）
  onDisk?: { baseUrl: string | null; model: string | null };
}

// info 存储值：per-tool map（键放宽 string：自定义工具名为非枚举值，5.4 起运行链路已 string 化）
export type CodeCliConfigs = Partial<Record<string, CodeCliToolState>>;

// info 终端应用枚举
export enum TerminalApp {
  SYSTEM_DEFAULT = 'Terminal',
  ITERM2 = 'iTerm2',
  KITTY = 'kitty',
  ALACRITTY = 'Alacritty',
  WEZTERM = 'WezTerm',
  GHOSTTY = 'Ghostty',
  TABBY = 'Tabby',
  // info Windows 终端
  WINDOWS_TERMINAL = 'WindowsTerminal',
  POWERSHELL = 'PowerShell',
  CMD = 'CMD',
  WSL = 'WSL',
}

// info 终端配置
export interface TerminalConfig {
  id: string;
  name: string;
  bundleId?: string;
}

// info 带命令的终端配置
export interface TerminalConfigWithCommand extends TerminalConfig {
  command: (directory: string, fullCommand: string) => { command: string; args: string[] };
}

// ====== CLI 配置文件 target 定义（对齐原版 src/shared/utils/cliConfig.ts） ======

// info 配置文件 target 枚举
export const CLI_CONFIG_TARGET_IDS = [
  'claude-settings',
  'codex-config',
  'codex-auth',
  'opencode-config',
  'gemini-env',
  'gemini-settings',
  'qwen-settings',
  'kimi-config',
  'pi-models',
  'pi-settings',
  'hermes-config',
  'hermes-env',
] as const;

// info 配置文件 target 类型
export type CliConfigTarget = (typeof CLI_CONFIG_TARGET_IDS)[number];

// info 配置文件语言类型
export type CliConfigLanguage = 'json' | 'toml' | 'dotenv' | 'yaml';

// info 单次事务性文件变更
export type CliConfigWriteFile =
  | { target: CliConfigTarget; content: string; delete?: never }
  | { target: 'codex-auth'; delete: true; content?: never };

// info 可通过配置文件配置的 CLI 工具（provider-less 的 qoder/copilot 不在其中）
export const FILE_CONFIGURED_CLI_TOOL_IDS = [
  CodeCli.CLAUDE_CODE,
  CodeCli.OPENAI_CODEX,
  CodeCli.OPEN_CODE,
  CodeCli.GEMINI_CLI,
  CodeCli.QWEN_CODE,
  CodeCli.KIMI_CODE,
  CodeCli.PI,
  CodeCli.HERMES,
] as const;

// info 配置文件工具类型
export type FileConfiguredCli = (typeof FILE_CONFIGURED_CLI_TOOL_IDS)[number];

// info 各 target 的配置文件路径与语言
export const CLI_CONFIG_FILE_SPECS: Record<
  CliConfigTarget,
  { label: string; path: string; language: CliConfigLanguage }
> = {
  'claude-settings': { label: 'Claude settings.json', path: '~/.claude/settings.json', language: 'json' },
  'codex-config': { label: 'Codex config.toml', path: '~/.codex/config.toml', language: 'toml' },
  'codex-auth': { label: 'Codex auth.json', path: '~/.codex/auth.json', language: 'json' },
  'opencode-config': { label: 'OpenCode opencode.json', path: '~/.config/opencode/opencode.json', language: 'json' },
  'gemini-env': { label: 'Gemini .env', path: '~/.gemini/.env', language: 'dotenv' },
  'gemini-settings': { label: 'Gemini settings.json', path: '~/.gemini/settings.json', language: 'json' },
  'qwen-settings': { label: 'Qwen settings.json', path: '~/.qwen/settings.json', language: 'json' },
  'kimi-config': { label: 'Kimi config.toml', path: '~/.kimi-code/config.toml', language: 'toml' },
  'pi-models': { label: 'Pi models.json', path: '~/.pi/agent/models.json', language: 'json' },
  'pi-settings': { label: 'Pi settings.json', path: '~/.pi/agent/settings.json', language: 'json' },
  'hermes-config': { label: 'Hermes config.yaml', path: '~/.hermes/config.yaml', language: 'yaml' },
  'hermes-env': { label: 'Hermes .env', path: '~/.hermes/.env', language: 'dotenv' },
};

// info 各工具对应的配置文件 target 列表
const CLI_CONFIG_TARGETS: Record<FileConfiguredCli, readonly CliConfigTarget[]> = {
  [CodeCli.CLAUDE_CODE]: ['claude-settings'],
  [CodeCli.OPENAI_CODEX]: ['codex-config', 'codex-auth'],
  [CodeCli.OPEN_CODE]: ['opencode-config'],
  [CodeCli.GEMINI_CLI]: ['gemini-env', 'gemini-settings'],
  [CodeCli.QWEN_CODE]: ['qwen-settings'],
  [CodeCli.KIMI_CODE]: ['kimi-config'],
  [CodeCli.PI]: ['pi-models', 'pi-settings'],
  [CodeCli.HERMES]: ['hermes-config', 'hermes-env'],
};

// info 判断工具是否可通过配置文件配置
export function isFileConfiguredCli(cliTool: string): cliTool is FileConfiguredCli {
  return (FILE_CONFIGURED_CLI_TOOL_IDS as readonly string[]).includes(cliTool);
}

// info 获取工具对应的配置文件 target 列表（非文件配置工具返回空数组）
export function getCliConfigTargets(cliTool: string): readonly CliConfigTarget[] {
  return isFileConfiguredCli(cliTool) ? CLI_CONFIG_TARGETS[cliTool] : [];
}

// info provider-less 工具（无模型选择，引导 CLI 内手动登录）
// info 放宽 ReadonlySet<string>：自定义工具亦视为 provider-less，可被 string 入参命中
export const PROVIDERLESS_CLI_TOOLS: ReadonlySet<string> = new Set([
  CodeCli.QODER_CLI,
  CodeCli.GITHUB_COPILOT_CLI,
]);

// ====== 编码 CLI 虚拟供应商条目（own-login / 本地网关） ======

// info own-login 虚拟 provider id（CLI 使用自身登录态，不注入平台凭据）
// info 持久化为 CodeCliToolState.current，命名空间前缀避免与真实 provider id 冲突
export const CLI_OWN_LOGIN_PROVIDER_ID = 'yuan:cli-own-login';

// info 本地 API 网关虚拟 provider id（真实 key 不落盘，走网关协议转换）
export const CLI_API_GATEWAY_PROVIDER_ID = 'yuan:api-gateway';

// info 网关在配置文件 provider key 段中的固定名称（ASCII，跨语言环境稳定）
export const CLI_API_GATEWAY_PROVIDER_NAME = 'gateway';

// info 判断是否为网关虚拟 provider id
export function isApiGatewayProviderId(id: string): boolean {
  return id === CLI_API_GATEWAY_PROVIDER_ID;
}

// info 可走自身登录（own-login）的工具（显示「使用 CLI 自身登录」虚拟条目）
// info 放宽 ReadonlySet<string>：selectedCliTool 放宽 string 后 .has 参数类型对齐
export const LOGIN_CAPABLE_CLI_TOOLS: ReadonlySet<string> = new Set([
  CodeCli.CLAUDE_CODE,
  CodeCli.OPENAI_CODEX,
  CodeCli.GEMINI_CLI,
  CodeCli.QWEN_CODE,
  CodeCli.KIMI_CODE,
  CodeCli.PI,
  CodeCli.HERMES,
]);

// info 可接入本地 API 网关的工具（显示「本地 API 网关」虚拟条目；DSH 支持 gateway/direct 双模式）
// info 放宽 ReadonlySet<string>：selectedCliTool 放宽 string 后 .has 参数类型对齐
export const GATEWAY_CAPABLE_CLI_TOOLS: ReadonlySet<string> = new Set([
  CodeCli.CLAUDE_CODE,
  CodeCli.OPENAI_CODEX,
  CodeCli.GEMINI_CLI,
  CodeCli.OPEN_CODE,
  CodeCli.QWEN_CODE,
  CodeCli.KIMI_CODE,
  CodeCli.PI,
  CodeCli.HERMES,
  CodeCli.DEEPSEEK_HARNESS,
]);

// ====== yuan-platform 业务层类型（跨进程共享） ======

// info 编码 CLI 工具配置（旧结构，迁移中间态，新代码请勿使用）
/** @deprecated 由 CodeCliConfigs 取代 */
export interface CliToolConfig {
  id: string;
  name: string;
  description: string;
  status: 'installed' | 'not-installed' | 'updating';
  version?: string;
  provider: string;
  providerId?: string;
  modelId?: string;
  enabled: boolean;
  path?: string;
  parameters?: string;
}

// info 编码 CLI 全局配置（旧结构，迁移中间态，新代码请勿使用）
/** @deprecated 由 CodeCliConfigs 取代 */
export interface CodeCliStoreConfig {
  tools: CliToolConfig[];
  globalProvider: string;
}

// info 终端信息
export interface TerminalInfo {
  id: string;
  name: string;
}

// info 启动工具参数
export interface LaunchToolInput {
  toolId: string;
  executable: string;
  directory: string;
  terminal: string;
  parameters?: string;
  providerId?: string;
  modelId?: string;
  // info 网关模式：通过本地 ApiGateway 转发，真实 key 不落盘
  gateway?: boolean;
  // info 登录流模式：启动命令固定追加 /login（不透传用户 parameters，防注入）
  loginFlow?: boolean;
}

// info 解析后的 Provider 配置
export interface ResolvedProviderConfig {
  apiKey: string | null;
  baseUrl: string | null;
  model: string | null;
  providerName: string;
  // info 供应商协议（OpenCode npm 包 / Pi api 类型按此推导，缺省按 openai-completions 处理）
  apiProtocol?: 'openai-completions' | 'openai-responses' | 'anthropic-messages' | 'google-gemini';
  // info 供应商自定义请求头（OpenCode options.headers 透传用）
  headers?: Record<string, string>;
  // info 供应商配置的备用模型列表（OpenCode/Pi 多模型写入展开用，裸模型 id 已去前缀去重）
  fallbackModels?: string[];
}
