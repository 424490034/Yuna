// info 编码 CLI 工具共享类型定义
// info 与 cherry-studio 的 src/shared/types/codeCli.ts 对齐
// info 定义 Code CLI 工具枚举、终端类型等跨进程契约类型

// info 编码 CLI 工具枚举
export enum CodeCli {
  CLAUDE_CODE = 'claude-code',
  OPENAI_CODEX = 'openai-codex',
  OPEN_CODE = 'opencode',
  OPENCLAW = 'openclaw',
  GEMINI_CLI = 'gemini-cli',
  QWEN_CODE = 'qwen-code',
  KIMI_CODE = 'kimi-code',
  QODER_CLI = 'qoder-cli',
  GITHUB_COPILOT_CLI = 'github-copilot-cli',
}

// info 预留虚拟 provider ID（"使用自己登录"选项）
export const CLI_OWN_LOGIN_PROVIDER_ID = 'cherry:cli-own-login';

// info 可通过自有账户登录运行的 CLI 工具
export const LOGIN_CAPABLE_CLI_TOOLS: ReadonlySet<CodeCli> = new Set([
  CodeCli.CLAUDE_CODE,
  CodeCli.OPENAI_CODEX,
  CodeCli.GEMINI_CLI,
  CodeCli.QWEN_CODE,
  CodeCli.KIMI_CODE,
]);

// info 预留虚拟 provider ID（API 网关选项）
export const CLI_API_GATEWAY_PROVIDER_ID = 'cherry:api-gateway';

// info 网关在 CLI 配置键中的固定 ASCII provider 名称段
export const CLI_API_GATEWAY_PROVIDER_NAME = 'gateway';

// info 判断是否为 API 网关 Provider ID
export function isApiGatewayProviderId(id: string): boolean {
  return id === CLI_API_GATEWAY_PROVIDER_ID;
}

// info 可通过 API 网关支持的 CLI 工具
export const GATEWAY_CAPABLE_CLI_TOOLS: ReadonlySet<CodeCli> = new Set([
  CodeCli.CLAUDE_CODE,
  CodeCli.OPENAI_CODEX,
  CodeCli.GEMINI_CLI,
  CodeCli.OPEN_CODE,
  CodeCli.QWEN_CODE,
  CodeCli.KIMI_CODE,
]);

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

// ====== yuan-platform 业务层类型（跨进程共享） ======

// info 编码 CLI 工具配置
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

// info 编码 CLI 全局配置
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
}

// info 解析后的 Provider 配置
export interface ResolvedProviderConfig {
  apiKey: string | null;
  baseUrl: string | null;
  model: string | null;
  providerName: string;
}