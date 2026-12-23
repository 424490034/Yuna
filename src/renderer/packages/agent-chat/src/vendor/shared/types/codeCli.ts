// info 编码 CLI 工具共享类型定义
// info 定义 Code CLI 工具枚举、终端类型等跨进程契约类型

// info 编码 CLI 工具枚举（含 OpenClaw 快捷卡片；OpenClaw 不走二进制安装/配置写盘链路）
export enum CodeCli {
  CLAUDE_CODE = 'claude-code',
  OPENAI_CODEX = 'openai-codex',
  OPEN_CODE = 'opencode',
  ANTIGRAVITY_CLI = 'antigravity-cli',
  QWEN_CODE = 'qwen-code',
  KIMI_CODE = 'kimi-code',
  QODER_CLI = 'qoder-cli',
  GITHUB_COPILOT_CLI = 'github-copilot-cli',
  PI = 'pi',
  HERMES = 'hermes',
  MINIMAX_CODE = 'minimax-code',
  DEEPSEEK_HARNESS = 'deepseek-harness',
  OPENCLAW = 'openclaw',
}

// info 工具 ID 类型
export type CodeCliId = CodeCli;

// info 工具 preset（9 项，含中文展示信息与模型协议）
export interface CodeCliToolPreset {
  id: CodeCliId;
  name: string;
  description: string;
  executable: string;
  packageName: string;
  // info mise 安装后端：registry（aqua 原生二进制）、npm（npm 包）或 pipx（uv 安装 Python 包）
  // info npm 后端不执行 postinstall，claude-code 等需下载原生二进制的包必须走 registry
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
  // info npm 后端必需的 peer 依赖校验对：传递性 peer 不会被 npm 自动安装，
  // info 安装/升级复验时从已装目录按运行时解析链校验，缺失判定安装不完整（如 DSH 的 dsh-scope）
  requiredPeer?: { host: string; peer: string };
  // info 允许执行安装期生命周期脚本（构建原生模块）的 npm 包白名单；
  // info 白名单外的包安装仍成功但跳过编译，运行期才暴露问题（需配合 requiredPeer 复验）
  npmAllowBuilds?: readonly string[];
  // info 随工具安装/卸载同步的内置技能目录名（对应 resources/code-cli-skills/<folder>）；
  // info 仅在已知该 CLI 技能目录时配置，缺省表示不参与技能同步
  skillFolderName?: string;
  // info 技能归属命名空间（用于卸载侧归属校验，避免误删用户自建同名技能）
  skillNamespace?: `code-cli:${string}`;
  // info ACP 对话接入预设（存在即可在 yuna 对话中启用该 CLI 的 ACP 会话）
  acp?: CodeCliAcpPreset;
}

// info 工具定义（除派生字段 miseTool 外），pipx extras 由推导消费后不落入 preset
export type CodeCliToolDefinition = Omit<CodeCliToolPreset, 'miseTool'> & {
  // info pipx 安装所需 extras（如 hermes 的 web 内置能力）
  pipxExtras?: readonly string[];
};

// info CLI 的 ACP 对话接入预设（存在 acp 字段即可接入 yuna ACP 对话）
// info adapter 型：mise npm backend 装精确版本 adapter 包后 spawn 其 bin；native 型：CLI 自带 ACP 支持
export interface CodeCliAcpPreset {
  // info 接入形态：native（CLI 原生 ACP）/ adapter（独立 ACP 适配包）
  kind: 'native' | 'adapter';
  // info adapter 型 npm 包名（mise npm backend 独立安装）
  acpPackageName?: string;
  // info adapter 精确版本 pin（禁 range，防漂移；native 型为空串）
  acpVersionPin: string;
  // info adapter 型 mise 解析的 bin 名（spawn 用，禁 npx）
  acpBinName?: string;
  // info native 型附加启动参数（如 --acp / acp）
  acpArgs: string[];
  // info 握手超时（ms，按 CLI 差异配置，如 gemini 系 70s / claude 系 150s）
  handshakeTimeoutMs: number;
  // info 会话恢复分支：meta（claudeCode meta resume）/ load（session/load）/ legacy（旧式注入）
  resumeKind: 'meta' | 'load' | 'legacy';
  // info 空闲挂起阈值（ms，默认 10 分钟）
  idleTtlMs?: number;
  // info 连接前是否校验登录态
  authRequired?: boolean;
  // info 是否支持流式输出
  supportsStreaming?: boolean;
  // info 是否支持跳过权限确认（YOLO）
  supportsYolo?: boolean;
  // info 模型注入环境变量键名（与本地网关注入配合）
  spawnEnvKeys?: string[];
  // info 免确认模式对应的后端原生 mode id（数据驱动：yolo/yoloNoSandbox 别名映射到它）
  yoloId?: string;
  // info 行为策略：sessionLoadViaMetaField=true 时以 _meta 方式恢复会话（否则走 session/load）
  behaviorPolicy?: { sessionLoadViaMetaField?: boolean };
  // info 推导字段：adapter 型 mise 安装 recipe（npm:<pkg>@<pin>），由 defineCodeCliTool 生成
  acpMiseTool?: string;
}

// info per-provider 配置
export interface CliProviderConfig {
  modelId: string | null;
  config?: Record<string, unknown>;
  sortIndex?: number;
  // info 多模态（图片输入）开关：true/false 显式覆盖，缺省跟随模型选择器/模型目录兜底
  supportsImage?: boolean;
  // info 1M 上下文开关：true 显式扩至不低于 1M，false 显式不扩，缺省跟随模型选择器兜底
  maxContext?: boolean;
  // info 启动副指令（per-provider 存储；面板/终端/ACP 快捷启动统一携带，空串表示未配置）
  parameters?: string;
}

// info 1M 上下文开关阈值：开启后上下文窗口扩展至不低于该值（与对话链路口径一致）
export const CLI_MAX_CONTEXT_TOKENS = 1_000_000;

// ====== DeepSeek Harness（DSH）专属类型 ======

// info DSH Agent 预设枚举（DSH 0.2.0 官方预设写入 web profile patch 的 agent-preset-registry；
// info 0.1.x 的 code 预设已不存在，对应新预设为 ptc）
export const DEEPSEEK_HARNESS_AGENT_PRESETS = [
  'inherit',
  'standard',
  'ptc',
  'minimal',
  'cordis',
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

// info DSH 默认设置（遵循默认值约定）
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

// info DSH 状态枚举（运行状态机）
export type DeepSeekHarnessStatus = 'stopped' | 'starting' | 'running' | 'error';

// info DSH 启动模式（direct：直连供应商端点；gateway：经由本地 API 网关转发）
export type DeepSeekHarnessLaunchMode = 'direct' | 'gateway';

// info DSH 启动入参
export interface DeepSeekHarnessStartInput {
  mode: DeepSeekHarnessLaunchMode;
  // info 模型目录完整 id（provider/model），后端解析 provider + 剥离前缀
  uniqueModelId: string;
  // info 网关来源（缺省 builtin）；configured 时使用已配置本地模型网关
  gatewaySource?: CliGatewaySource;
  // info 已配置本地模型网关 id（仅 configured 模式）
  gatewayId?: string;
  // info 已配置网关裸模型 id（仅 configured 模式）
  gatewayModelId?: string;
  // info 已配置网关锁定底层供应商 id（仅 configured 模式，缺省按网关优先级挑选）
  gatewayModelProviderId?: string;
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

// ====== 编码 CLI 域诊断（Doctor）类型 ======

// info 检查结论状态
export type CodeCliDoctorStatus = 'pass' | 'warn' | 'fail';

// info 检查项标识
export type CodeCliDoctorCheckId = 'managed-tools' | 'claude-login';

// info 检查项详情变体
export type CodeCliDoctorDetailVariant =
  | 'broken-install'
  | 'operation-in-flight'
  | 'inventory-incomplete'
  | 'version-mismatch'
  | 'not-logged-in';

// info 证据项（供排障展示）
export interface CodeCliDoctorEvidence {
  key: string;
  value: string;
}

// info 单项检查结论
export interface CodeCliDoctorCheckResult {
  id: CodeCliDoctorCheckId;
  status: CodeCliDoctorStatus;
  // info 结论变体（pass 时缺省）
  detail?: CodeCliDoctorDetailVariant;
  // info 面向用户的一句话说明
  message: string;
  // info 涉及的工具名（托管工具检查用）
  tools?: string[];
  // info 证据
  evidence?: CodeCliDoctorEvidence[];
}

// info 整体诊断结果
export interface CodeCliDoctorReport {
  checkedAt: number;
  checks: CodeCliDoctorCheckResult[];
}

// ====== 托管进程（DSH / Hermes Dashboard）状态广播类型 ======

// info 托管进程状态枚举（主进程持有并广播，渲染层订阅）
export type ManagedToolStatus = 'stopped' | 'starting' | 'running' | 'error';

// info 托管进程状态快照（含运行态地址）
export interface ManagedToolStatusState {
  status: ManagedToolStatus;
  url?: string;
}

// ====== Hermes（Dashboard 托管）专属类型 ======

// info Hermes 状态枚举（运行状态机，驱动 Hermes Dashboard 控制器）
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

// info ACP adapter 安装状态（adapter 型 CLI 单独托管，如 Claude 的 claude-agent-acp）
export type CodeCliAcpAdapterStatus =
  | 'not-installed'
  | 'installing'
  | 'installed'
  | 'updating'
  | 'error';

// info ACP adapter 状态快照
export interface CodeCliAcpAdapterState {
  // info 安装状态
  status: CodeCliAcpAdapterStatus;
  // info 已安装版本（mise active 槽）
  version?: string;
  // info 最近一次失败原因
  error?: string;
}

// info per-tool 状态
export interface CodeCliToolState {
  providers: Record<string, CliProviderConfig>;
  current: string | null;
  terminal?: string;
  directory?: string;
  // info 启动副指令（追加在启动命令后的快捷参数，如 --auto；空串/缺省表示未配置）
  parameters?: string;
  version?: string;
  latestVersion?: string;
  // info 二进制自报版本（安装/升级后执行 --version 取回；与 version 不一致说明原生二进制被替换）
  reportedVersion?: string;
  installStatus: InstallStatus;
  // info 安装失败错误消息（持久化，重启/刷新后失败原因仍可见）
  installError?: string;
  // info ACP 对话接入开关（默认关闭，用户在工具设置卡自主开启）
  acpEnabled?: boolean;
  // info ACP adapter 托管状态（native 型 CLI 不写；adapter 型由平台安装链路维护）
  acpAdapter?: CodeCliAcpAdapterState;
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

// ====== CLI 配置文件 target 定义 ======

// info 配置文件 target 枚举
export const CLI_CONFIG_TARGET_IDS = [
  'claude-settings',
  'codex-config',
  'codex-auth',
  'opencode-config',
  'qwen-settings',
  'kimi-config',
  'pi-models',
  'pi-settings',
  'hermes-config',
  'hermes-env',
  'minimax-config',
] as const;

// info 配置文件 target 类型
export type CliConfigTarget = (typeof CLI_CONFIG_TARGET_IDS)[number];

// info 配置文件语言类型
export type CliConfigLanguage = 'json' | 'toml' | 'dotenv' | 'yaml';

// info 配置文件路径基准：默认按用户 home 展开（~/ 前缀），hermes-home 按运行时解析的 Hermes home 展开
export type CliConfigPathBase = 'hermes-home';

// info 单次事务性文件变更
export type CliConfigWriteFile =
  | { target: CliConfigTarget; content: string; delete?: never }
  | { target: 'codex-auth'; delete: true; content?: never };

// info 可通过配置文件配置的 CLI 工具（provider-less 的 qoder/copilot 与 env 注入型 antigravity 不在其中）
export const FILE_CONFIGURED_CLI_TOOL_IDS = [
  CodeCli.CLAUDE_CODE,
  CodeCli.OPENAI_CODEX,
  CodeCli.OPEN_CODE,
  CodeCli.QWEN_CODE,
  CodeCli.KIMI_CODE,
  CodeCli.PI,
  CodeCli.HERMES,
  CodeCli.MINIMAX_CODE,
] as const;

// info 配置文件工具类型
export type FileConfiguredCli = (typeof FILE_CONFIGURED_CLI_TOOL_IDS)[number];

// info 各 target 的配置文件路径与语言
// info pathBase 为 hermes-home 时 path 相对运行时解析的 Hermes home（HERMES_HOME 或平台默认目录），
// info 而非固定 ~/.hermes —— 否则用户自定义 HERMES_HOME 时写盘位置与 CLI 实际读取位置不一致
export const CLI_CONFIG_FILE_SPECS: Record<
  CliConfigTarget,
  { label: string; path: string; language: CliConfigLanguage; pathBase?: CliConfigPathBase }
> = {
  'claude-settings': { label: 'Claude settings.json', path: '~/.claude/settings.json', language: 'json' },
  'codex-config': { label: 'Codex config.toml', path: '~/.codex/config.toml', language: 'toml' },
  'codex-auth': { label: 'Codex auth.json', path: '~/.codex/auth.json', language: 'json' },
  'opencode-config': { label: 'OpenCode opencode.json', path: '~/.config/opencode/opencode.json', language: 'json' },
  'qwen-settings': { label: 'Qwen settings.json', path: '~/.qwen/settings.json', language: 'json' },
  'kimi-config': { label: 'Kimi config.toml', path: '~/.kimi-code/config.toml', language: 'toml' },
  'pi-models': { label: 'Pi models.json', path: '~/.pi/agent/models.json', language: 'json' },
  'pi-settings': { label: 'Pi settings.json', path: '~/.pi/agent/settings.json', language: 'json' },
  'hermes-config': { label: 'Hermes config.yaml', path: 'config.yaml', pathBase: 'hermes-home', language: 'yaml' },
  'hermes-env': { label: 'Hermes .env', path: '.env', pathBase: 'hermes-home', language: 'dotenv' },
  'minimax-config': { label: 'MiniMax Code config.yaml', path: '~/.minimax/config.yaml', language: 'yaml' },
};

// info 各工具对应的配置文件 target 列表
const CLI_CONFIG_TARGETS: Record<FileConfiguredCli, readonly CliConfigTarget[]> = {
  [CodeCli.CLAUDE_CODE]: ['claude-settings'],
  [CodeCli.OPENAI_CODEX]: ['codex-config', 'codex-auth'],
  [CodeCli.OPEN_CODE]: ['opencode-config'],
  [CodeCli.QWEN_CODE]: ['qwen-settings'],
  [CodeCli.KIMI_CODE]: ['kimi-config'],
  [CodeCli.PI]: ['pi-models', 'pi-settings'],
  [CodeCli.HERMES]: ['hermes-config', 'hermes-env'],
  [CodeCli.MINIMAX_CODE]: ['minimax-config'],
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

// info 编码 CLI 本地网关来源：内置全局网关 / 设置中已配置的本地模型网关
export type CliGatewaySource = 'builtin' | 'configured';

// info 网关来源配置键（存于 providerConfig.config）
export const CLI_GATEWAY_SOURCE_CONFIG_KEY = 'gatewaySource';

// info 已配置网关 id 配置键
export const CLI_GATEWAY_ID_CONFIG_KEY = 'gatewayId';

// info 已配置网关模型 id（裸模型名）配置键
export const CLI_GATEWAY_MODEL_ID_CONFIG_KEY = 'gatewayModelId';

// info 已配置网关模型所属供应商 id 配置键（用于展示与元数据回查）
export const CLI_GATEWAY_MODEL_PROVIDER_CONFIG_KEY = 'gatewayModelProviderId';

// info 读取网关来源（缺省视为内置网关，兼容历史配置）
export function readCliGatewaySource(
  config?: Record<string, unknown>,
): CliGatewaySource {
  return config?.[CLI_GATEWAY_SOURCE_CONFIG_KEY] === 'configured'
    ? 'configured'
    : 'builtin';
}

// info 可走自身登录（own-login）的工具（显示「使用 CLI 自身登录」虚拟条目）
// info 放宽 ReadonlySet<string>：selectedCliTool 放宽 string 后 .has 参数类型保持一致
export const LOGIN_CAPABLE_CLI_TOOLS: ReadonlySet<string> = new Set([
  CodeCli.CLAUDE_CODE,
  CodeCli.OPENAI_CODEX,
  CodeCli.ANTIGRAVITY_CLI,
  CodeCli.QWEN_CODE,
  CodeCli.KIMI_CODE,
  CodeCli.PI,
  CodeCli.HERMES,
  CodeCli.MINIMAX_CODE,
]);

// info 可接入本地 API 网关的工具（显示「本地 API 网关」虚拟条目；DSH 支持 gateway/direct 双模式）
// info 放宽 ReadonlySet<string>：selectedCliTool 放宽 string 后 .has 参数类型保持一致
export const GATEWAY_CAPABLE_CLI_TOOLS: ReadonlySet<string> = new Set([
  CodeCli.CLAUDE_CODE,
  CodeCli.OPENAI_CODEX,
  CodeCli.ANTIGRAVITY_CLI,
  CodeCli.OPEN_CODE,
  CodeCli.QWEN_CODE,
  CodeCli.KIMI_CODE,
  CodeCli.PI,
  CodeCli.HERMES,
  CodeCli.DEEPSEEK_HARNESS,
  CodeCli.MINIMAX_CODE,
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
  // info 网关模式：通过本地网关转发，真实 key 不落盘
  gateway?: boolean;
  // info 网关来源（缺省 builtin）；configured 时通过 gatewayId 引用已配置网关
  gatewaySource?: CliGatewaySource;
  // info 已配置本地模型网关 id（仅 configured 模式）
  gatewayId?: string;
  // info 已配置网关锁定底层供应商 id（仅 configured 模式；providerId:modelId 地址语义，
  // info 缺省按网关优先级挑选，锁定的供应商+模型组合不存在时按模型不允许处理）
  gatewayModelProviderId?: string;
  // info 登录流模式：启动命令固定追加 /login（不透传用户 parameters，防注入）
  loginFlow?: boolean;
  // info antigravity 隔离数据目录：以 --gemini_dir 传给 CLI，隔离用户 ~/.gemini
  geminiDir?: string;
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
