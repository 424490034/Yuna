/**
 * pluginContributionExtended — 插件工具/钩子/设置三类贡献解析
 *
 * 口径：
 * - 声明非法一律报错（fail-loud），但只跳过该条目，不影响插件其余贡献与其他插件；
 * - 工具参数使用 JSON Schema（object），执行入口为脚本或 MCP；
 * - 钩子映射到 hooksService 事件；设置映射到设置注册表条目。
 */

import type { HookKind } from '../../core/hookContractCore';
import type { SettingType } from '../settings/settingsRegistryCore';

/** 贡献门控标记（RD9：workflow 类插件贡献仅在对应工作流激活的会话放行） */
export interface PluginContributionGate {
  /** 门控类型（当前仅 workflow） */
  kind: 'workflow';
  /** 工作流标识 */
  id: string;
}

/** 工具脚本执行入口 */
export interface PluginToolScriptExecution {
  /** 执行类型 */
  kind: 'script';
  /** 可执行命令 */
  command: string;
  /** 固定参数 */
  args?: string[];
  /** 超时（毫秒） */
  timeoutMs?: number;
}

/** 工具 MCP 委派入口 */
export interface PluginToolMcpExecution {
  /** 执行类型 */
  kind: 'mcp';
  /** MCP server 名 */
  server: string;
  /** 远端工具名 */
  tool: string;
}

/** 工具 cordis 运行入口（插件在主进程内注册的同名工具） */
export interface PluginToolCordisExecution {
  /** 执行类型 */
  kind: 'cordis';
  /** 提供工具的插件 id */
  pluginId: string;
}

/** 工具执行入口 */
export type PluginToolExecution =
  | PluginToolScriptExecution
  | PluginToolMcpExecution
  | PluginToolCordisExecution;

/** 插件工具贡献 */
export interface PluginToolItem {
  /** 唯一 id */
  id: string;
  /** 工具名 */
  name: string;
  /** 描述 */
  description: string;
  /** JSON Schema（object） */
  inputSchema: Record<string, unknown>;
  /** 执行入口 */
  execution: PluginToolExecution;
  /** 来源域 */
  origin: 'user' | 'project';
  /** 门控标记（RD9：workflow 类贡献仅激活会话放行；缺省 = 无门控） */
  gate?: PluginContributionGate;
}

/** 插件钩子贡献 */
export interface PluginHookItem {
  /** 唯一 id */
  id: string;
  /** 钩子名 */
  name: string;
  /** 事件类型 */
  kind: HookKind;
  /** 工具匹配器 */
  matcher: string;
  /** 子进程命令 */
  command: string;
  /** 超时（毫秒） */
  timeoutMs: number;
  /** 是否启用 */
  enabled: boolean;
  /** 归属工作流 id（设置后仅该工作流已初始化时才参与合并） */
  workflowId?: string;
}

/** 插件设置贡献 */
export interface PluginSettingItem {
  /** 完整设置 id（已加插件前缀） */
  id: string;
  /** 原始键 */
  key: string;
  /** 类型 */
  type: SettingType;
  /** 默认值 */
  defaultValue: unknown;
  /** 描述 */
  description: string;
  /** enum 允许值 */
  enumValues?: string[];
}

/** 三类贡献解析结论 */
export interface ParsedPluginContributions {
  /** 工具 */
  tools: PluginToolItem[];
  /** 钩子 */
  hooks: PluginHookItem[];
  /** 设置 */
  settings: PluginSettingItem[];
  /** 工作流声明（原始段，由工作流解析器归一） */
  workflow?: unknown;
  /** 逐条错误（fail-loud） */
  errors: string[];
}

/** 自有清单 contribution 支持的字段（其余键一律视为未知贡献类型） */
export const KNOWN_CONTRIBUTION_FIELDS: ReadonlySet<string> = new Set([
  'skillsDir',
  'commands',
  'tools',
  'hooks',
  'settings',
  'workflow',
]);

/** 合法钩子事件 */
const HOOK_KINDS: ReadonlySet<string> = new Set<HookKind>([
  'pre-tool',
  'post-tool',
  'session-end',
  'pre-shutdown',
]);

/** 合法设置类型 */
const SETTING_TYPES: ReadonlySet<string> = new Set<SettingType>([
  'boolean',
  'string',
  'number',
  'enum',
  'array',
  'record',
]);

/** 默认钩子超时（毫秒） */
const DEFAULT_HOOK_TIMEOUT_MS = 5_000;

/** 安全插件前缀（设置 id 与工具 id 归一） */
function sanitizeSegment(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** 安全设置键（保留驼峰大小写，仅替换非法字符） */
function sanitizeSettingKey(raw: string): string {
  return raw
    .trim()
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** 解析字符串数组（宽松） */
function asStringArray(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) {
    return undefined;
  }
  const items = raw.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
  return items.length > 0 ? items.map((item) => item.trim()) : undefined;
}

/** 解析单个工具声明 */
function parseTool(raw: unknown, pluginKey: string, origin: 'user' | 'project'): PluginToolItem | string {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return 'tools 条目必须是对象';
  }
  const record = raw as Record<string, unknown>;
  const name = typeof record.name === 'string' ? record.name.trim() : '';
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(name)) {
    return `tools 工具名非法：${name || '(空)'}`;
  }
  const schema = record.inputSchema;
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) {
    return `tools.${name} 缺少 JSON Schema 对象`;
  }
  const schemaRecord = schema as Record<string, unknown>;
  if (schemaRecord.type !== 'object') {
    return `tools.${name} inputSchema.type 必须为 object`;
  }
  const executionRaw = record.execution;
  if (!executionRaw || typeof executionRaw !== 'object' || Array.isArray(executionRaw)) {
    return `tools.${name} 缺少 execution`;
  }
  const exec = executionRaw as Record<string, unknown>;
  let execution: PluginToolExecution | null = null;
  if (exec.kind === 'script') {
    const command = typeof exec.command === 'string' ? exec.command.trim() : '';
    if (!command) {
      return `tools.${name} script.command 缺失`;
    }
    execution = {
      kind: 'script',
      command,
      ...(asStringArray(exec.args) ? { args: asStringArray(exec.args) } : {}),
      ...(typeof exec.timeoutMs === 'number' && exec.timeoutMs > 0
        ? { timeoutMs: Math.floor(exec.timeoutMs) }
        : {}),
    };
  } else if (exec.kind === 'mcp') {
    const server = typeof exec.server === 'string' ? exec.server.trim() : '';
    const tool = typeof exec.tool === 'string' ? exec.tool.trim() : '';
    if (!server || !tool) {
      return `tools.${name} mcp.server/tool 缺失`;
    }
    execution = { kind: 'mcp', server, tool };
  }
  if (!execution) {
    return `tools.${name} execution.kind 非法（script/mcp）`;
  }
  return {
    id: `plugin-tool:${pluginKey}:${name}`,
    name,
    description: typeof record.description === 'string' ? record.description.trim() : '',
    inputSchema: schemaRecord,
    execution,
    origin,
  };
}

/** 解析单个钩子声明 */
function parseHook(raw: unknown, pluginKey: string): PluginHookItem | string {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return 'hooks 条目必须是对象';
  }
  const record = raw as Record<string, unknown>;
  const kind = typeof record.kind === 'string' ? record.kind.trim() : '';
  if (!HOOK_KINDS.has(kind)) {
    return `hooks kind 非法：${kind || '(空)'}`;
  }
  const command = typeof record.command === 'string' ? record.command.trim() : '';
  if (!command) {
    return 'hooks.command 缺失';
  }
  const name = typeof record.name === 'string' && record.name.trim() ? record.name.trim() : `plugin-hook-${kind}`;
  const timeoutMs =
    typeof record.timeoutMs === 'number' && Number.isFinite(record.timeoutMs)
      ? Math.max(500, Math.min(30_000, Math.floor(record.timeoutMs)))
      : DEFAULT_HOOK_TIMEOUT_MS;
  const workflowId =
    typeof record.workflowId === 'string' && record.workflowId.trim()
      ? record.workflowId.trim()
      : undefined;
  return {
    id: `plugin-hook:${pluginKey}:${name}`,
    name,
    kind: kind as HookKind,
    matcher: typeof record.matcher === 'string' && record.matcher.trim() ? record.matcher.trim() : '*',
    command,
    timeoutMs,
    enabled: record.enabled !== false,
    ...(workflowId ? { workflowId } : {}),
  };
}

/** 解析单个设置声明 */
function parseSetting(
  raw: unknown,
  pluginKey: string,
): PluginSettingItem | string {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return 'settings 条目必须是对象';
  }
  const record = raw as Record<string, unknown>;
  const key = sanitizeSettingKey(typeof record.key === 'string' ? record.key : '');
  if (!key) {
    return 'settings.key 缺失或非法';
  }
  const type = typeof record.type === 'string' ? record.type.trim() : '';
  if (!SETTING_TYPES.has(type)) {
    return `settings.${key} type 非法：${type || '(空)'}`;
  }
  const enumValues = asStringArray(record.enumValues);
  if (type === 'enum' && (!enumValues || enumValues.length === 0)) {
    return `settings.${key} enum 需要 enumValues`;
  }
  return {
    id: `plugin.${pluginKey}.${key}`,
    key,
    type: type as SettingType,
    defaultValue: record.default,
    description:
      typeof record.description === 'string' && record.description.trim()
        ? record.description.trim()
        : `插件设置 ${key}`,
    ...(enumValues ? { enumValues } : {}),
  };
}

/** 解析插件贡献声明（三类逐条隔离，错误聚合返回） */
export function parsePluginExtendedContributions(params: {
  contribution: unknown;
  pluginKey: string;
  origin: 'user' | 'project';
}): ParsedPluginContributions {
  const out: ParsedPluginContributions = { tools: [], hooks: [], settings: [], errors: [] };
  const contribution =
    params.contribution && typeof params.contribution === 'object' && !Array.isArray(params.contribution)
      ? (params.contribution as Record<string, unknown>)
      : {};
  // info 未知贡献类型 fail-loud：只记录错误，不阻断同插件其他已知贡献
  for (const field of Object.keys(contribution)) {
    if (!KNOWN_CONTRIBUTION_FIELDS.has(field)) {
      out.errors.push(`contribution.${field} 未知贡献类型`);
    }
  }
  const pluginKey = sanitizeSegment(params.pluginKey) || 'plugin';
  const collect = <T extends { id: string }>(
    group: string,
    rawList: unknown,
    parse: (raw: unknown) => T | string,
    target: T[],
  ): void => {
    if (rawList === undefined) {
      return;
    }
    if (!Array.isArray(rawList)) {
      out.errors.push(`${group} 必须是数组`);
      return;
    }
    rawList.forEach((raw, index) => {
      const parsed = parse(raw);
      if (typeof parsed === 'string') {
        out.errors.push(`${group}[${index}]：${parsed}`);
      } else {
        target.push(parsed);
      }
    });
  };
  collect('tools', contribution.tools, (raw) => parseTool(raw, pluginKey, params.origin), out.tools);
  collect('hooks', contribution.hooks, (raw) => parseHook(raw, pluginKey), out.hooks);
  collect('settings', contribution.settings, (raw) => parseSetting(raw, pluginKey), out.settings);
  // info 工作流声明原样透传：归一由 workflowContributionCore 统一负责（含 id/phases 校验）
  if (contribution.workflow !== undefined) {
    out.workflow = contribution.workflow;
  }
  return out;
}

/** 校验工具参数是否满足 JSON Schema（required + 顶层类型） */
export function validateToolArguments(
  schema: Record<string, unknown>,
  args: Record<string, unknown>,
): string | null {
  const required = asStringArray(schema.required) ?? [];
  for (const key of required) {
    if (args[key] === undefined || args[key] === null) {
      return `缺少必填参数：${key}`;
    }
  }
  const properties =
    schema.properties && typeof schema.properties === 'object' && !Array.isArray(schema.properties)
      ? (schema.properties as Record<string, unknown>)
      : {};
  for (const [key, value] of Object.entries(args)) {
    const propertySchema = properties[key];
    if (!propertySchema || typeof propertySchema !== 'object' || Array.isArray(propertySchema)) {
      continue;
    }
    const expected = (propertySchema as Record<string, unknown>).type;
    if (typeof expected !== 'string') {
      continue;
    }
    const actual = Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value;
    if (expected === 'array' && actual === 'array') continue;
    if (expected !== actual) {
      return `参数 ${key} 类型应为 ${expected}，实际为 ${actual}`;
    }
  }
  return null;
}
