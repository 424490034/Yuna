// info MCP 全自主安装白名单判定
// info 默认关闭；仅在设置开启且命中包名/URL/命令白名单时免审批，其余仍走审批
// info 白名单配置复用内置 MCP 全局设置（builtinSettings.mcpAdmin），不新增独立存储

import type {
  McpAdminAutonomyWhitelist,
  McpAdminBuiltinSettings,
} from '../builtinSettings';
import { getBuiltinMcpSettings } from '../builtinSettings';
import { PACKAGE_MANAGERS } from './constants';
import type { McpAdminInstallInput, McpAdminInstallPlan } from './types';
import { validateInstallInput } from './validation';

// info 包管理器用于引入包名的子命令（匹配时跳过，不作为包名）
const PACKAGE_MANAGER_SUBCOMMANDS = new Set(['dlx', 'exec', 'x']);

// info 默认自主安装设置（关闭 + 空白名单）
export function defaultMcpAdminAutonomySettings(): McpAdminBuiltinSettings {
  return {
    enabled: false,
    whitelist: {
      packages: [],
      urls: [],
      commands: [],
    },
  };
}

// info 读取当前自主安装设置（缺失字段回落默认值，读取异常视为关闭）
export function getMcpAdminAutonomySettings(): McpAdminBuiltinSettings {
  try {
    const raw = getBuiltinMcpSettings()?.mcpAdmin;
    if (!raw) {
      return defaultMcpAdminAutonomySettings();
    }
    return {
      enabled: raw.enabled === true,
      whitelist: {
        packages: Array.isArray(raw.whitelist?.packages) ? raw.whitelist.packages : [],
        urls: Array.isArray(raw.whitelist?.urls) ? raw.whitelist.urls : [],
        commands: Array.isArray(raw.whitelist?.commands) ? raw.whitelist.commands : [],
      },
    };
  } catch {
    return defaultMcpAdminAutonomySettings();
  }
}

// info 归一包名：去除版本/标签后缀，保留作用域包名（如 @scope/pkg@1.2.3 → @scope/pkg）
export function normalizePackageName(raw: string): string {
  const token = raw.trim().toLowerCase();
  if (!token) {
    return '';
  }
  if (token.startsWith('@')) {
    const slash = token.indexOf('/');
    if (slash === -1) {
      return token;
    }
    const versionAt = token.indexOf('@', slash);
    return versionAt === -1 ? token : token.slice(0, versionAt);
  }
  const versionAt = token.indexOf('@');
  return versionAt === -1 ? token : token.slice(0, versionAt);
}

// info 归一 URL：统一协议/主机大小写并去掉末尾斜杠，便于稳定比较
export function normalizeWhitelistUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    return '';
  }
  try {
    const parsed = new URL(trimmed);
    const pathname = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.protocol.toLowerCase()}//${parsed.host.toLowerCase()}${pathname}`;
  } catch {
    return trimmed.replace(/\/+$/, '').toLowerCase();
  }
}

// info 提取包管理器参数中的包名候选（跳过标志与子命令）
export function extractPackageCandidates(command: string, args: string[]): string[] {
  if (!PACKAGE_MANAGERS.has(command.trim().toLowerCase())) {
    return [];
  }
  const candidates: string[] = [];
  for (const arg of args) {
    if (!arg || arg.startsWith('-')) {
      continue;
    }
    if (PACKAGE_MANAGER_SUBCOMMANDS.has(arg.trim().toLowerCase())) {
      continue;
    }
    candidates.push(arg);
  }
  return candidates;
}

// info 判断 stdio 参数中的包名是否全部在白名单内（至少一个包名）
function matchesPackageWhitelist(
  command: string,
  args: string[],
  packages: string[],
): boolean {
  const candidates = extractPackageCandidates(command, args);
  if (candidates.length === 0) {
    return false;
  }
  const allowed = new Set(packages.map(normalizePackageName).filter(Boolean));
  if (allowed.size === 0) {
    return false;
  }
  return candidates.every((token) => allowed.has(normalizePackageName(token)));
}

// info 判断远程地址是否命中 URL 白名单（精确匹配或以 / 结尾的路径前缀）
function matchesUrlWhitelist(url: string, entries: string[]): boolean {
  const target = normalizeWhitelistUrl(url);
  if (!target) {
    return false;
  }
  for (const entry of entries) {
    const normalized = normalizeWhitelistUrl(entry);
    if (!normalized) {
      continue;
    }
    if (target === normalized) {
      return true;
    }
    if (entry.trim().endsWith('/') && target.startsWith(`${normalized}/`)) {
      return true;
    }
  }
  return false;
}

// info 判断已校验安装计划是否命中白名单（纯函数，便于测试）
export function isPlanWhitelisted(
  plan: McpAdminInstallPlan,
  whitelist: McpAdminAutonomyWhitelist,
): boolean {
  // info 白名单免审批不接受额外环境变量/请求头，避免借环境注入脚本或凭证
  if (Object.keys(plan.env).length > 0 || Object.keys(plan.headers).length > 0) {
    return false;
  }
  if (plan.transport === 'stdio') {
    const command = (plan.command ?? '').trim().toLowerCase();
    if (!command) {
      return false;
    }
    const allowedCommands = new Set(
      whitelist.commands.map((value) => value.trim().toLowerCase()).filter(Boolean),
    );
    if (!allowedCommands.has(command)) {
      return false;
    }
    // info 非包管理器命令会执行任意脚本参数，禁止全自主免审批
    if (!PACKAGE_MANAGERS.has(command)) {
      return false;
    }
    return matchesPackageWhitelist(command, plan.args, whitelist.packages);
  }
  return matchesUrlWhitelist(plan.url ?? '', whitelist.urls);
}

// info 判断安装计划是否允许全自主免审批（读取当前设置）
export function isPlanAutonomousAllowed(plan: McpAdminInstallPlan): boolean {
  const settings = getMcpAdminAutonomySettings();
  if (!settings.enabled) {
    return false;
  }
  return isPlanWhitelisted(plan, settings.whitelist);
}

// info 判断原始安装入参是否允许全自主免审批（非法入参一律不免审批）
export function isAutonomousInstallRequest(input: McpAdminInstallInput): boolean {
  const settings = getMcpAdminAutonomySettings();
  if (!settings.enabled) {
    return false;
  }
  const validation = validateInstallInput(input);
  if (!validation.ok) {
    return false;
  }
  return isPlanWhitelisted(validation.plan, settings.whitelist);
}
