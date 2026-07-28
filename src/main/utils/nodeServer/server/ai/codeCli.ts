// info 编码 CLI 配置管理 + 启动管理 API handler
import { CodeCliStore } from '../../store/ai/codeCli';
import type { CodeCliStoreConfig, CliToolConfig } from '../../store/ai/codeCli';
import { execSync, spawn } from 'child_process';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { app } from 'electron';
import { appPath, isDevelopment } from '../../../../config/config';
import { getProviderService } from '../../../openclaw/services/providers/provider-service';
import { getApiKey } from '../../../openclaw/utils/secure-storage';
import { getProviderApiKeyFromOpenClaw } from '../../../openclaw/utils/openclaw-auth';

// ====== 工具函数 ======

/** 获取内置 node.exe 所在目录 */
function getBundledNodeDir(): string {
  if (isDevelopment) {
    return path.join(appPath, 'resources', 'bin', 'win32-x64');
  }
  // 打包后：resources/bin/ 目录下直接就是 node.exe
  return path.join(process.resourcesPath, 'bin');
}

/** 获取 bat 临时目录 */
function getTempDir(): string {
  const dir = path.join(os.tmpdir(), 'yuan-platform', 'code-cli');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

/** cmd.exe 元字符转义 (^ % & | > < ") */
function escapeBatchText(value: string): string {
  return value
    .replace(/\^/g, '^^')
    .replace(/\%/g, '%%')
    .replace(/\&/g, '^&')
    .replace(/\|/g, '^|')
    .replace(/\>/g, '^>')
    .replace(/\</g, '^<')
    .replace(/\"/g, '^"')
    .replace(/\n/g, '^\n');
}

// ====== 终端检测 ======

interface TerminalInfo {
  id: string;
  name: string;
}

function detectAvailableTerminals(): TerminalInfo[] {
  const terminals: TerminalInfo[] = [];

  // CMD - 始终可用
  terminals.push({ id: 'cmd', name: '命令提示符' });

  // PowerShell - 尝试检测
  try {
    execSync('where powershell', { stdio: 'ignore' });
    terminals.push({ id: 'powershell', name: 'PowerShell' });
  } catch {
    // 尝试 pwsh (PowerShell Core)
    try {
      execSync('where pwsh', { stdio: 'ignore' });
      terminals.push({ id: 'powershell', name: 'PowerShell Core' });
    } catch {
      // 没有 PowerShell
    }
  }

  // Windows Terminal
  try {
    execSync('where wt', { stdio: 'ignore' });
    terminals.push({ id: 'windows-terminal', name: 'Windows Terminal' });
  } catch {
    // 未安装 Windows Terminal
  }

  return terminals;
}

// ====== Provider 配置解析 ======

interface ResolvedProviderConfig {
  apiKey: string | null;
  baseUrl: string | null;
  model: string | null;
  providerName: string;
}

/** 从 OpenClaw ProviderService 解析指定 provider 的配置 */
async function resolveProviderConfig(providerId: string): Promise<ResolvedProviderConfig | null> {
  try {
    const providerService = getProviderService();
    if (!providerService) return null;

    // 获取 provider 账户信息
    const account = await providerService.getAccount(providerId);
    if (!account) {
      // 尝试通过 listAccounts 查找
      const accounts = await providerService.listAccounts();
      const found = accounts.find((a) => a.id === providerId || a.vendorId === providerId);
      if (!found) return null;

      // 尝试从 OpenClaw auth-profiles 获取 API Key
      const apiKey = await getProviderApiKeyFromOpenClaw(providerId);
      return {
        apiKey,
        baseUrl: found.baseUrl || null,
        model: found.model || null,
        providerName: found.label || providerId,
      };
    }

    // 从 secure storage 获取 API Key
    const apiKey = await getApiKey(account.id);
    // 如果 secure storage 没有，尝试从 OpenClaw auth-profiles 获取
    const fallbackApiKey = apiKey || await getProviderApiKeyFromOpenClaw(providerId);

    return {
      apiKey: fallbackApiKey,
      baseUrl: account.baseUrl || null,
      model: account.model || null,
      providerName: account.label || providerId,
    };
  } catch {
    return null;
  }
}

// ====== CLI 配置文件写入 ======

/** 获取 CLI 配置文件的用户目录 */
function getCliConfigDir(toolId: string): string {
  const home = os.homedir();
  switch (toolId) {
    case 'claude-code':
      return path.join(home, '.claude');
    case 'codex-cli':
      return path.join(home, '.codex');
    case 'opencode':
      return path.join(home, '.config', 'opencode');
    default:
      return path.join(home, `.${toolId}`);
  }
}

/** 为 Claude Code 生成 settings.json */
function buildClaudeCodeConfig(provider: ResolvedProviderConfig, model?: string): Record<string, unknown> {
  const config: Record<string, unknown> = {
    env: {},
  };

  if (provider.apiKey) {
    config.env = {
      ...(config.env as Record<string, string>),
      ANTHROPIC_API_KEY: provider.apiKey,
    };
  }
  if (provider.baseUrl) {
    config.env = {
      ...(config.env as Record<string, string>),
      ANTHROPIC_BASE_URL: provider.baseUrl,
    };
  }
  if (model || provider.model) {
    config.env = {
      ...(config.env as Record<string, string>),
      ANTHROPIC_MODEL: model || provider.model,
    };
  }

  // 设置 permissions 允许自动执行
  config.permissions = {
    defaultMode: 'fullAccess',
  };

  return config;
}

/** 为 Codex CLI 生成 config.toml */
function buildCodexConfig(provider: ResolvedProviderConfig, model?: string): string {
  const lines: string[] = [];

  if (model || provider.model) {
    lines.push(`model = "${model || provider.model}"`);
  }

  const providerName = 'yuan-platform';
  if (provider.baseUrl) {
    lines.push('');
    lines.push(`[model_providers.cherry-${providerName}]`);
    lines.push(`name = "${providerName}"`);
    lines.push(`base_url = "${provider.baseUrl}"`);
    lines.push(`wire_api = "responses"`);
    lines.push(`requires_openai_auth = true`);
  }

  lines.push('');
  lines.push(`model_provider = "cherry-${providerName}"`);

  return lines.join('\n');
}

/** 为 Codex CLI 生成 auth.json */
function buildCodexAuth(provider: ResolvedProviderConfig): Record<string, string> {
  const auth: Record<string, string> = {};
  if (provider.apiKey) {
    auth.OPENAI_API_KEY = provider.apiKey;
  }
  return auth;
}

/** 为 OpenCode 生成 opencode.json */
function buildOpenCodeConfig(provider: ResolvedProviderConfig, model?: string): Record<string, unknown> {
  const modelId = model || provider.model || 'claude-sonnet-4-20250514';
  const providerName = 'yuan-platform';

  return {
    $schema: 'https://opencode.ai/config.json',
    model: `cherry-${providerName}/${modelId}`,
    provider: {
      [`cherry-${providerName}`]: {
        name: `cherry-${providerName}`,
        options: {
          apiKey: provider.apiKey || '',
          baseURL: provider.baseUrl || '',
        },
        models: {
          [modelId]: {
            name: modelId,
          },
        },
      },
    },
  };
}

/** 写入 CLI 配置文件 */
async function writeCliToolConfig(
  tool: CliToolConfig,
  provider: ResolvedProviderConfig,
): Promise<{ success: boolean; message?: string }> {
  const configDir = getCliConfigDir(tool.id);

  try {
    // 确保配置目录存在
    if (!fs.existsSync(configDir)) {
      fs.mkdirSync(configDir, { recursive: true });
    }

    switch (tool.id) {
      case 'claude-code': {
        const settingsPath = path.join(configDir, 'settings.json');
        const settings = buildClaudeCodeConfig(provider, tool.parameters);
        fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2), 'utf-8');
        return { success: true };
      }

      case 'codex-cli': {
        // 写入 config.toml
        const configPath = path.join(configDir, 'config.toml');
        const tomlContent = buildCodexConfig(provider, tool.parameters);
        fs.writeFileSync(configPath, tomlContent, 'utf-8');

        // 写入 auth.json
        const authPath = path.join(configDir, 'auth.json');
        const authContent = buildCodexAuth(provider);
        fs.writeFileSync(authPath, JSON.stringify(authContent, null, 2), 'utf-8');

        return { success: true };
      }

      case 'opencode': {
        const configPath = path.join(configDir, 'opencode.json');
        const config = buildOpenCodeConfig(provider, tool.parameters);
        fs.writeFileSync(configPath, JSON.stringify(config, null, 2), 'utf-8');
        return { success: true };
      }

      default:
        return { success: false, message: `不支持的 CLI 工具: ${tool.id}` };
    }
  } catch (error) {
    return { success: false, message: `写入配置文件失败: ${error}` };
  }
}

// ====== 启动 CLI 工具（增强版） ======

interface LaunchToolInput {
  toolId: string;
  executable: string;
  directory: string;
  terminal: string;
  parameters?: string;
  providerId?: string;
  modelId?: string;
}

interface LaunchToolResult {
  success: boolean;
  message?: string;
}

function launchToolHandler({
  requestBody,
}: {
  requestBody: { body: LaunchToolInput };
}): LaunchToolResult {
  const { executable, directory, terminal, parameters } = requestBody.body;

  // 校验目录存在
  if (!fs.existsSync(directory)) {
    return { success: false, message: `目录不存在: ${directory}` };
  }

  // 获取内置 node 目录
  const bundledNodeDir = getBundledNodeDir();
  const bundledNodeExe = path.join(bundledNodeDir, 'node.exe');

  // 构建命令：优先从内置 node 的 npm 全局 bin 查找 CLI 工具
  const npmGlobalBin = path.join(bundledNodeDir, 'node_modules', '.bin');
  const cmdPath = [npmGlobalBin, bundledNodeDir, '%PATH%'].join(';');

  const baseCommand = parameters
    ? `"${executable}" ${parameters}`
    : `"${executable}"`;

  // 先设置 PATH 再执行，确保能找到通过内置 npm 安装的 CLI 工具
  const command = `set "PATH=${escapeBatchText(cmdPath)}" && ${baseCommand}`;

  // 生成 bat 文件
  const tempDir = getTempDir();
  const timestamp = Date.now();
  const batFileName = `launch_${executable}_${timestamp}.bat`;
  const batFilePath = path.join(tempDir, batFileName);

  const batContent = [
    '@echo off',
    'chcp 65001 >nul 2>&1',
    `title ${executable} - Yuan Platform`,
    'echo ================================================',
    'echo Yuan Platform Code CLI Launcher',
    `echo Tool: ${executable}`,
    `echo Directory: ${directory}`,
    'echo ================================================',
    '',
    `if not exist "${directory.replace(/%/g, '%%')}" goto :dir_missing`,
    '',
    `pushd "${directory.replace(/%/g, '%%')}"`,
    'if errorlevel 1 goto :pushd_failed',
    '',
    'cls',
    '',
    command,
    '',
    'goto :end',
    '',
    ':dir_missing',
    'echo ERROR: 目录不存在',
    `echo Target: ${directory}`,
    'pause',
    'exit /b 1',
    '',
    ':pushd_failed',
    'echo ERROR: 无法切换到目录',
    'pause',
    'exit /b 1',
    '',
    ':end',
    'pause',
  ].join('\r\n');

  fs.writeFileSync(batFilePath, batContent, 'utf8');

  // 60 秒后自动清理 bat 文件
  setTimeout(() => {
    try {
      if (fs.existsSync(batFilePath)) fs.unlinkSync(batFilePath);
    } catch {
      // 忽略清理错误
    }
  }, 60000);

  // 根据选择的终端启动
  try {
    switch (terminal) {
      case 'powershell':
        spawn('powershell', ['-NoExit', '-Command', `& '${batFilePath}'`], {
          detached: true,
          stdio: 'ignore',
        });
        break;
      case 'windows-terminal':
        spawn('wt', ['--', 'cmd', '/c', batFilePath], {
          detached: true,
          stdio: 'ignore',
        });
        break;
      case 'cmd':
      default:
        spawn('cmd', ['/c', batFilePath], {
          detached: true,
          stdio: 'ignore',
        });
        break;
    }
    return { success: true };
  } catch (error) {
    return { success: false, message: `启动失败: ${error}` };
  }
}

// ====== 导出 ======

// info 获取编码 CLI 配置
export async function getConfigHandler(): Promise<{ data: CodeCliStoreConfig }> {
  const config = await CodeCliStore.getConfig();
  return { data: config };
}

// info 保存编码 CLI 完整配置
export async function saveConfigHandler({
  requestBody,
}: {
  requestBody: { body: CodeCliStoreConfig };
}): Promise<{ data: { ok: boolean } }> {
  const config = requestBody.body;
  await CodeCliStore.saveConfig(config);
  return { data: { ok: true } };
}

// info 安装/更新工具状态
export async function installToolHandler({
  requestBody,
}: {
  requestBody: { body: { toolId: string; version?: string } };
}): Promise<{ data: { ok: boolean } }> {
  const { toolId, version } = requestBody.body;
  const config = await CodeCliStore.getConfig();

  // 尝试通过内置 npm 安装 CLI 工具包
  const bundledNodeDir = getBundledNodeDir();
  const npmPath = path.join(bundledNodeDir, 'node.exe');
  const npmCli = path.join(bundledNodeDir, 'node_modules', 'npm', 'bin', 'npm-cli.js');

  // 工具包名映射
  const packageMap: Record<string, string> = {
    'claude-code': '@anthropic-ai/claude-code',
    'codex-cli': '@openai/codex',
    'opencode': 'opencode-ai',
  };

  const packageName = packageMap[toolId];
  if (packageName && fs.existsSync(npmPath) && fs.existsSync(npmCli)) {
    try {
      execSync(`"${npmPath}" "${npmCli}" install -g "${packageName}"`, {
        cwd: bundledNodeDir,
        stdio: 'pipe',
        timeout: 120000,
      });
    } catch (installError) {
      // 安装失败，回退到仅标记状态
      console.warn(`[codeCli] npm install failed for ${toolId}:`, installError);
    }
  }

  config.tools = config.tools.map((t) =>
    t.id === toolId ? { ...t, status: 'installed' as const, version: version || '1.0.0' } : t,
  );
  await CodeCliStore.saveConfig(config);
  return { data: { ok: true } };
}

// info 移除工具
export async function removeToolHandler({
  requestBody,
}: {
  requestBody: { body: { toolId: string } };
}): Promise<{ data: { ok: boolean } }> {
  const { toolId } = requestBody.body;
  const config = await CodeCliStore.getConfig();

  // 尝试通过内置 npm 卸载
  const bundledNodeDir = getBundledNodeDir();
  const npmPath = path.join(bundledNodeDir, 'node.exe');
  const npmCli = path.join(bundledNodeDir, 'node_modules', 'npm', 'bin', 'npm-cli.js');

  const packageMap: Record<string, string> = {
    'claude-code': '@anthropic-ai/claude-code',
    'codex-cli': '@openai/codex',
    'opencode': 'opencode-ai',
  };

  const packageName = packageMap[toolId];
  if (packageName && fs.existsSync(npmPath) && fs.existsSync(npmCli)) {
    try {
      execSync(`"${npmPath}" "${npmCli}" uninstall -g "${packageName}"`, {
        cwd: bundledNodeDir,
        stdio: 'pipe',
        timeout: 30000,
      });
    } catch {
      // 卸载失败，忽略
    }
  }

  config.tools = config.tools.map((t) =>
    t.id === toolId
      ? { ...t, status: 'not-installed' as const, version: undefined, path: undefined, parameters: undefined }
      : t,
  );
  await CodeCliStore.saveConfig(config);
  return { data: { ok: true } };
}

// info 获取可用终端列表
export function getAvailableTerminalsHandler(): { data: { terminals: TerminalInfo[] } } {
  const terminals = detectAvailableTerminals();
  return { data: { terminals } };
}

// info 启动 CLI 工具
export { launchToolHandler };

// info 解析 Provider 配置
export async function resolveProviderHandler({
  requestBody,
}: {
  requestBody: { body: { providerId: string } };
}): Promise<{ data: ResolvedProviderConfig | null }> {
  const { providerId } = requestBody.body;
  const config = await resolveProviderConfig(providerId);
  return { data: config };
}

// info 写入 CLI 配置文件
export async function writeConfigFilesHandler({
  requestBody,
}: {
  requestBody: { body: { toolId: string; providerId: string; modelId?: string } };
}): Promise<{ success: boolean; message?: string }> {
  const { toolId, providerId, modelId } = requestBody.body;

  // 获取工具配置
  const config = await CodeCliStore.getConfig();
  const tool = config.tools.find((t) => t.id === toolId);
  if (!tool) {
    return { success: false, message: `未找到工具 ${toolId}` };
  }

  // 解析 Provider 配置
  const provider = await resolveProviderConfig(providerId);
  if (!provider) {
    return { success: false, message: `未找到 Provider 配置: ${providerId}` };
  }

  if (!provider.apiKey) {
    return { success: false, message: `Provider ${providerId} 未配置 API Key` };
  }

  // 写入配置文件
  return await writeCliToolConfig(tool, provider);
}

// info 检测 CLI 工具版本
export function checkVersionHandler({
  requestBody,
}: {
  requestBody: { body: { toolId: string } };
}): { data: { version: string | null } } {
  const { toolId } = requestBody.body;

  // 可执行文件名映射
  const execMap: Record<string, string> = {
    'claude-code': 'claude',
    'codex-cli': 'codex',
    'opencode': 'opencode',
  };

  const executable = execMap[toolId] || toolId;

  try {
    const bundledNodeDir = getBundledNodeDir();
    const npmGlobalBin = path.join(bundledNodeDir, 'node_modules', '.bin');
    const cmdPath = [npmGlobalBin, bundledNodeDir, '%PATH%'].join(';');

    const result = execSync(
      `set "PATH=${escapeBatchText(cmdPath)}" && "${executable}" --version`,
      { encoding: 'utf-8', timeout: 10000, stdio: 'pipe' },
    );

    const version = result.trim().split('\n')[0].trim();
    return { data: { version: version || null } };
  } catch {
    return { data: { version: null } };
  }
}