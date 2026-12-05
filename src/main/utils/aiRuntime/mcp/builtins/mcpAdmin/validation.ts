// info MCP 管理工具安装校验入口
// info 收敛名称/传输/命令/地址/作用域/凭证规则，输出可直接落库的安装计划

import type { McpServerConfig } from '../../types';
import {
  ALLOWED_TRANSPORTS,
  DEFAULT_TIMEOUT_MS,
  MAX_TIMEOUT_MS,
  MIN_TIMEOUT_MS,
  NAME_PATTERN,
  RESERVED_NAMES,
} from './constants';
import { toStringMap, validateArgs, validateCommand, validateCredentialMap } from './commandRules';
import { validateUrl } from './urlRules';
import type {
  McpAdminInstallInput,
  McpAdminInstallPlan,
  McpAdminRisk,
  McpAdminTransport,
  McpAdminValidationResult,
} from './types';

// info 审计脱敏对外转发（核心编排从这里统一引入）
export { redactUrlForAudit } from './urlRules';

// info 名称归一（用于重复项比较）
export function normalizeServerName(name: string): string {
  return name.trim().toLowerCase();
}

// info 判断是否为保留名称（内置/插件/IDE 前缀）
export function isReservedServerName(name: string): boolean {
  const lower = normalizeServerName(name);
  if (RESERVED_NAMES.has(lower)) {
    return true;
  }
  return (
    lower.startsWith('plugin-mcp:') ||
    lower.startsWith('ide.') ||
    lower.startsWith('builtin.')
  );
}

// info 判断 server 名称是否合法
export function isValidServerName(name: string): boolean {
  return NAME_PATTERN.test(name);
}

// info 判断传输类型是否合法
function isAllowedTransport(value: string): value is McpAdminTransport {
  return (ALLOWED_TRANSPORTS as readonly string[]).includes(value);
}

// info 归一超时毫秒
function normalizeTimeout(raw: number | undefined): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return DEFAULT_TIMEOUT_MS;
  }
  return Math.min(Math.max(Math.trunc(raw), MIN_TIMEOUT_MS), MAX_TIMEOUT_MS);
}

// info 组装风险分级
function buildRisk(transport: McpAdminTransport, loopback: boolean): McpAdminRisk {
  if (transport === 'stdio') {
    return {
      level: 'high',
      reasons: ['stdio 会在本机执行第三方命令', '首次下载第三方包可能带来供应链风险'],
      requiresApproval: true,
    };
  }
  if (loopback) {
    return {
      level: 'low',
      reasons: ['本机回环地址，不暴露到外部网络'],
      requiresApproval: true,
    };
  }
  return {
    level: 'medium',
    reasons: ['远程 server 会读取请求内容并可返回工具指令'],
    requiresApproval: true,
  };
}

// info 校验安装入参并生成安装计划
export function validateInstallInput(input: McpAdminInstallInput): McpAdminValidationResult {
  const rawName = typeof input.name === 'string' ? input.name.trim() : '';
  if (!rawName) {
    return { ok: false, errorCode: 'invalid_name', error: 'name 不能为空' };
  }
  if (!NAME_PATTERN.test(rawName)) {
    return {
      ok: false,
      errorCode: 'invalid_name',
      error: 'name 需以字母或数字开头，仅允许字母数字与 _ . : -，长度不超过 100',
    };
  }
  if (isReservedServerName(rawName)) {
    return {
      ok: false,
      errorCode: 'reserved_name',
      error: `"${rawName}" 为保留名称（内置/插件/IDE），禁止安装`,
    };
  }

  const rawTransport = typeof input.transport === 'string' ? input.transport.trim() : '';
  if (!isAllowedTransport(rawTransport)) {
    return {
      ok: false,
      errorCode: 'invalid_transport',
      error: `不支持的传输类型: ${rawTransport || '(空)'}，仅允许 stdio/sse/streamableHttp`,
    };
  }

  const rawScope = typeof input.scope === 'string' ? input.scope.trim() : 'user';
  if (rawScope !== 'user') {
    return {
      ok: false,
      errorCode: 'invalid_scope',
      error: '当前版本仅支持 user 作用域，project 作用域尚未开放',
    };
  }

  const env = toStringMap(input.env);
  const envCheck = validateCredentialMap('env', env);
  if (!envCheck.ok) {
    return envCheck;
  }

  const headers = toStringMap(input.headers);
  const headersCheck = validateCredentialMap('headers', headers);
  if (!headersCheck.ok) {
    return headersCheck;
  }

  const autoStart = input.autoStart !== false;
  const timeoutMs = normalizeTimeout(input.timeoutMs);

  if (rawTransport === 'stdio') {
    const commandResult = validateCommand(typeof input.command === 'string' ? input.command : '');
    if (!commandResult.ok) {
      return commandResult;
    }
    const argsResult = validateArgs(commandResult.command, input.args);
    if (!argsResult.ok) {
      return argsResult;
    }
    return {
      ok: true,
      plan: {
        name: rawName,
        transport: 'stdio',
        command: commandResult.command,
        args: argsResult.args,
        env,
        headers: {},
        scope: 'user',
        autoStart,
        timeoutMs,
        risk: buildRisk('stdio', false),
      },
    };
  }

  const urlResult = validateUrl(input.url);
  if (!urlResult.ok) {
    return urlResult;
  }
  return {
    ok: true,
    plan: {
      name: rawName,
      transport: rawTransport,
      args: [],
      env,
      url: urlResult.url,
      headers,
      scope: 'user',
      autoStart,
      timeoutMs,
      risk: buildRisk(rawTransport, urlResult.loopback),
    },
  };
}

// info 判断既有配置与安装计划是否等价（用于同名幂等）
export function isEquivalentServerConfig(
  existing: McpServerConfig,
  plan: McpAdminInstallPlan,
): boolean {
  if (existing.transport !== plan.transport) {
    return false;
  }
  if (plan.transport === 'stdio') {
    const existingArgs = existing.args ?? [];
    return (
      (existing.command ?? '') === (plan.command ?? '') &&
      existingArgs.length === plan.args.length &&
      existingArgs.every((arg, index) => arg === plan.args[index])
    );
  }
  return (existing.baseUrl ?? '') === (plan.url ?? '');
}
