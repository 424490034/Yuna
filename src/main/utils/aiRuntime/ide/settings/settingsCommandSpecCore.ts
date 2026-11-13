// info 设置命令值规格：! 前缀识别 + 参数分词 + 受控命令白名单 + 只读动作校验
// info 安全口径：不经过 shell，仅允许白名单中的密钥/密管 CLI，拒绝路径、解释器、shell 操作符与写动作
import { assertSettingCommandReadOnly } from './settingsCommandPolicyCore';

// info 命令值前缀（字符串值以 ! 开头表示执行命令取标准输出）
export const SETTING_COMMAND_PREFIX = '!';

// info 受控命令白名单（常见密钥/密管 CLI；不含 shell 与通用解释器）
const ALLOWED_SETTING_COMMANDS: readonly string[] = [
  'op',
  'bw',
  'pass',
  'secret-tool',
  'security',
  'gpg',
  'vault',
  'aws',
  'az',
  'gcloud',
  'sops',
  'kwallet-query',
  'keychain',
];

// info 禁止的可执行扩展名（脚本类需 shell 解释，绕过受控执行）
const FORBIDDEN_COMMAND_EXTENSIONS: readonly string[] = [
  '.bat',
  '.cmd',
  '.com',
  '.ps1',
  '.sh',
  '.js',
  '.mjs',
  '.cjs',
];

// info shell 操作符（未加引号时拒绝，保持命令值语义单一）
const SHELL_OPERATORS = ';|&<>`';

// info 解析后的命令规格
export interface SettingCommandSpec {
  // info 可执行名（已归一为小写、去 .exe）
  command: string;
  // info 参数列表（不经过 shell）
  args: string[];
}

// info 判定是否为命令值
export function isCommandSettingValue(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith(SETTING_COMMAND_PREFIX);
}

// info 白名单查询（测试/文档展示）
export function allowedSettingCommands(): readonly string[] {
  return ALLOWED_SETTING_COMMANDS;
}

// info 命令参数分词（支持单/双引号与反斜杠转义；拒绝未闭合引号与 shell 操作符）
export function tokenizeSettingCommand(text: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: "'" | '"' | null = null;
  let escaping = false;
  let started = false;
  for (const char of text) {
    if (escaping) {
      current += char;
      escaping = false;
      started = true;
      continue;
    }
    if (quote === null && char === '\\') {
      escaping = true;
      started = true;
      continue;
    }
    if (quote !== null) {
      if (char === quote) {
        quote = null;
      } else {
        current += char;
      }
      started = true;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      started = true;
      continue;
    }
    if (/\s/.test(char)) {
      if (started) {
        tokens.push(current);
        current = '';
        started = false;
      }
      continue;
    }
    if (SHELL_OPERATORS.includes(char)) {
      throw new Error(`shell operator not allowed in command value: ${char}`);
    }
    current += char;
    started = true;
  }
  if (escaping) {
    throw new Error('command value ends with an escape character');
  }
  if (quote !== null) {
    throw new Error('command value has an unclosed quote');
  }
  if (started) {
    tokens.push(current);
  }
  return tokens;
}

// info 归一化命令名（小写、去 .exe）
function normalizeCommandName(raw: string): string {
  const lower = raw.toLowerCase();
  return lower.endsWith('.exe') ? lower.slice(0, -4) : lower;
}

// info 校验命令名（拒绝空值、路径、脚本扩展名与白名单外命令）
function assertCommandAllowed(raw: string): string {
  const command = normalizeCommandName(raw);
  if (command.length === 0) {
    throw new Error('command value is empty');
  }
  if (raw.includes('/') || raw.includes('\\')) {
    throw new Error(`command path not allowed: ${raw}`);
  }
  if (FORBIDDEN_COMMAND_EXTENSIONS.some((extension) => command.endsWith(extension))) {
    throw new Error(`command type not allowed: ${raw}`);
  }
  if (!ALLOWED_SETTING_COMMANDS.includes(command)) {
    throw new Error(`command not allowed: ${command}`);
  }
  return command;
}

// info 解析命令值（失败抛错，错误文案可直接透出）
export function parseSettingCommand(value: string): SettingCommandSpec {
  const text = value.slice(SETTING_COMMAND_PREFIX.length).trim();
  if (text.length === 0) {
    throw new Error('command value is empty');
  }
  if (/[\r\n\0]/.test(text)) {
    throw new Error('command value must be a single line');
  }
  const tokens = tokenizeSettingCommand(text);
  const [rawCommand, ...args] = tokens;
  if (!rawCommand) {
    throw new Error('command value is empty');
  }
  const command = assertCommandAllowed(rawCommand);
  // info 命令名合法后继续校验参数只读，避免白名单 CLI 的破坏性子命令被放行
  assertSettingCommandReadOnly(command, args);
  return { command, args };
}
