// info 智能体轮次配置：按 agentId 读取提示词/模型/工具/MCP/权限/环境变量约束，供 IDE 轮次组装使用
import { isMcpToolForServer } from '../../core/tools/mcp/mcpTools';
import { IDE_READONLY_MODE_STRIP_TOOLS, shouldStripMcpToolName } from './chatModeCore';
// info 智能体权限模式：取自 AgentConfig.permissionMode；未知值回落 default
export type IdeAgentPermissionMode = 'default' | 'acceptEdits' | 'bypassPermissions' | 'plan';
// info 智能体轮次配置（仅承载本轮生效的白名单字段）
export interface IdeAgentTurnProfile {
  agentId: string; // 智能体标识
  name: string; // 显示名称（缺省回落 agentId）
  systemPrompt: string; // 专属系统提示词
  modelRef: string | null; // 偏好模型（null 继承当前对话模型）
  planModelRef: string | null; // 规划模型（plan 场景；null 沿用常规模型）
  smallModelRef: string | null; // 小模型（辅助场景；null 沿用角色设置/主模型）
  permissionMode: IdeAgentPermissionMode; // 权限模式（只收紧不放宽）
  envVars: Record<string, string>; // 执行环境变量（执行前经 resolveIdeAgentEnvVars 过滤）
  maxTurns: number | null; // 最大工具步数（null 沿用设置域上限）
  disabledTools: string[]; // 禁用工具名单（按工具名精确匹配）
  mcps: string[]; // MCP 白名单（空=不限制）
}
// info 归一化字符串数组：去空白、丢弃非字符串与空值、按首次出现去重
function normalizeStringList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const texts = value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  return Array.from(new Set(texts));
}
// info 归一化权限模式：非法/缺失值一律回退 default（更严一侧）
function normalizePermissionMode(value: unknown): IdeAgentPermissionMode {
  const mode = typeof value === 'string' ? value.trim() : '';
  const allowed = ['plan', 'acceptEdits', 'bypassPermissions'];
  return allowed.includes(mode) ? (mode as IdeAgentPermissionMode) : 'default';
}
// info 环境变量键名合法性（POSIX 形态；非法键名直接丢弃）
const ENV_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
// info 归一化环境变量：仅保留合法键与字符串值（键去空白，值原样保留）
function normalizeEnvVars(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .map(([key, item]) => [key.trim(), item] as const)
      .filter(([key, item]) => ENV_KEY_PATTERN.test(key) && typeof item === 'string'),
  ) as Record<string, string>;
}
// info 归一化最大轮次：仅接受正有限数（向下取整），其余回退 null（继承设置域）
function normalizeMaxTurns(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : null;
}
// info 读取可空字符串字段（去空白后空串回落 null）
function readNullableRef(value: unknown): string | null {
  return (typeof value === 'string' ? value.trim() : '') || null;
}
// info 把注册中心返回的智能体配置归一化为轮次配置（缺失字段按空值处理）
export function normalizeIdeAgentTurnProfile(
  agentId: string,
  config: unknown,
): IdeAgentTurnProfile | null {
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    return null;
  }
  const record = config as Record<string, unknown>;
  const name = typeof record.name === 'string' ? record.name.trim() : '';
  const systemPrompt = typeof record.systemPrompt === 'string' ? record.systemPrompt.trim() : '';
  return {
    agentId,
    name: name || agentId,
    systemPrompt,
    modelRef: readNullableRef(record.modelRef),
    planModelRef: readNullableRef(record.planModelRef),
    smallModelRef: readNullableRef(record.smallModelRef),
    permissionMode: normalizePermissionMode(record.permissionMode),
    envVars: normalizeEnvVars(record.envVars),
    maxTurns: normalizeMaxTurns(record.maxTurns),
    disabledTools: normalizeStringList(record.disabledTools),
    mcps: normalizeStringList(record.mcps),
  };
}
// info 按 agentId 读取智能体配置（不存在或读取失败时返回 null，回退 IDE 默认行为）
export async function loadIdeAgentTurnProfile(
  agentId: string | undefined,
): Promise<IdeAgentTurnProfile | null> {
  const id = typeof agentId === 'string' ? agentId.trim() : '';
  if (!id) {
    return null;
  }
  try {
    const { getSubagentRegistry } = await import('../../agents/subagents/SubagentRegistry');
    const registry = getSubagentRegistry();
    await registry.load();
    return normalizeIdeAgentTurnProfile(id, registry.getById(id));
  } catch {
    return null;
  }
}
// info 构造智能体提示词段（无专属提示词时不注入）
export function buildIdeAgentPromptSection(profile: IdeAgentTurnProfile): string | null {
  const prompt = profile.systemPrompt.trim();
  if (!prompt) {
    return null;
  }
  return [
    '## 当前智能体',
    `你正在以「${profile.name}」身份对话。以下专属指令优先于通用行为说明：`,
    prompt,
  ].join('\n');
}
// info 表单工具名 → IDE 实际工具名别名（同一能力在 IDE 模式下可能以原生/代理两种名字存在）
const IDE_TOOL_ALIASES: Readonly<Record<string, readonly string[]>> = {
  executeCommand: ['run_command', 'bash', 'terminal'],
  bash: ['run_command', 'terminal'],
  terminal: ['run_command', 'bash'],
  listDirectory: ['list_dir'],
  searchInFiles: ['grep'],
  searchInFilesRg: ['grep'],
  readFile: ['read'],
  writeFile: ['write'],
  openclawEdit: ['edit'],
  openclawGlob: ['glob'],
  openclawGrep: ['grep'],
  openCmd: ['run_command'],
  openPowerShell: ['run_command'],
};
// info 工具策略字段（permissionMode 可选：旧调用方只声明禁用名单/白名单时按 default 处理）
export type IdeAgentToolPolicy = Pick<IdeAgentTurnProfile, 'disabledTools' | 'mcps'> &
  Partial<Pick<IdeAgentTurnProfile, 'permissionMode'>>;
// info 应用智能体工具策略：按禁用名单（含能力别名）剔除工具，按 MCP 白名单收敛外部工具，plan 权限收敛为只读
export function applyIdeAgentToolPolicy(
  tools: Record<string, unknown>,
  profile: IdeAgentToolPolicy,
): void {
  const disabled = new Set<string>();
  for (const name of profile.disabledTools) {
    disabled.add(name);
    for (const alias of IDE_TOOL_ALIASES[name] ?? []) disabled.add(alias);
  }
  for (const name of Object.keys(tools)) {
    if (disabled.has(name)) {
      delete tools[name];
      continue;
    }
    if (!name.startsWith('mcp__') || profile.mcps.length === 0) {
      continue;
    }
    if (!profile.mcps.some((server) => isMcpToolForServer(name, server))) {
      delete tools[name];
    }
  }
  // info 白名单生效时移除 MCP 发现/资源读取入口，防止绕过白名单访问其它 server
  if (profile.mcps.length > 0) {
    delete tools['tool_search'];
    delete tools['list_mcp_resources'];
    delete tools['read_mcp_resource'];
  }
  // info plan 权限：与只读模式同口径收敛（写类工具与 MCP 入口全部移除），只收紧不放宽
  if (profile.permissionMode === 'plan') {
    for (const name of IDE_READONLY_MODE_STRIP_TOOLS) delete tools[name];
    for (const name of Object.keys(tools)) if (shouldStripMcpToolName(name)) delete tools[name];
  }
}
// info 执行环境禁止注入的键（进程/加载器/内部通道类，防提权与内部覆盖篡改）
const DENIED_ENV_KEYS: ReadonlySet<string> = new Set([
  'PATH', 'PATHEXT', 'COMSPEC', 'SHELL', 'BASH_ENV', 'ENV', 'NODE_OPTIONS', 'NODE_PATH', 'LD_PRELOAD',
  'LD_LIBRARY_PATH', 'DYLD_INSERT_LIBRARIES', 'DYLD_LIBRARY_PATH', 'ELECTRON_RUN_AS_NODE',
]);
// info 执行环境禁止注入的前缀（内部覆盖与动态加载器类）
const DENIED_ENV_PREFIXES: readonly string[] = ['YUNA_', 'ELECTRON_', 'LD_', 'DYLD_'];
// info 环境变量注入上限（最小暴露：键数量与单值长度封顶）
const MAX_ENV_KEYS = 32; const MAX_ENV_VALUE_CHARS = 4096;
// info 生成可注入工具执行环境的变量（过滤危险键/超限项；空对象表示零注入）
export function resolveIdeAgentEnvVars(
  profile: { envVars?: Record<string, string> } | null | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(profile?.envVars ?? {})) {
    if (Object.keys(out).length >= MAX_ENV_KEYS) {
      break;
    }
    const denied =
      !ENV_KEY_PATTERN.test(key) ||
      DENIED_ENV_KEYS.has(key) ||
      DENIED_ENV_PREFIXES.some((prefix) => key.startsWith(prefix));
    if (!denied) {
      out[key] = value.slice(0, MAX_ENV_VALUE_CHARS);
    }
  }
  return out;
}
// info 解析本轮模型：plan 场景优先规划模型；否则智能体固定模型优先；均空时继承当前对话模型
export function resolveIdeAgentModelId(
  explicitModelId: string | undefined,
  profile: IdeAgentTurnProfile | null,
  scenario: 'chat' | 'plan' = 'chat',
): string | undefined {
  if (scenario === 'plan' && profile?.planModelRef) {
    return profile.planModelRef;
  }
  if (profile?.modelRef) {
    return profile.modelRef;
  }
  const explicit = typeof explicitModelId === 'string' ? explicitModelId.trim() : '';
  return explicit || undefined;
}
// info 解析小模型：智能体 smallModelRef 优先，缺失时回退调用方给定默认（角色设置/主模型）
export function resolveIdeAgentSmallModelId(
  profile: IdeAgentTurnProfile | null,
  fallbackModelId?: string,
): string | undefined {
  if (profile?.smallModelRef) {
    return profile.smallModelRef;
  }
  return (typeof fallbackModelId === 'string' ? fallbackModelId.trim() : '') || undefined;
}
// info 解析本轮工具步数上限：maxTurns 只收紧设置域上限（永不提高）
export function resolveIdeAgentTurnMaxSteps(
  baseMaxSteps: number,
  profile: IdeAgentTurnProfile | null,
): number {
  const limit = profile?.maxTurns;
  return typeof limit !== 'number' || limit <= 0 ? baseMaxSteps : Math.min(baseMaxSteps, limit);
}
// info 权限策略基线（与 IDE 交互设置同构的最小形状）
export interface IdeAgentSafetyBaseline {
  confirmWrites: boolean; // 写类工具是否需要确认
  shellPermissionMode: 'always' | 'rules' | 'ask_every_time'; // shell 三档策略
  shouldAvoidPermissionPrompts?: boolean; // 是否避免权限提示（可选透传）
}
// info 应用智能体权限覆盖：plan 强制逐次确认；其余模式保持用户设置（严禁放宽安全边界）
export function applyIdeAgentPermissionOverlay<T extends IdeAgentSafetyBaseline>(
  baseline: T,
  profile: IdeAgentTurnProfile | null,
): T {
  if (!profile || profile.permissionMode !== 'plan') {
    return baseline;
  }
  return {
    ...baseline,
    confirmWrites: true,
    shellPermissionMode: 'ask_every_time',
    ...(baseline.shouldAvoidPermissionPrompts === undefined
      ? {}
      : { shouldAvoidPermissionPrompts: false }),
  };
}
