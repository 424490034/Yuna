// info 智能体轮次配置：按 agentId 读取提示词/模型/工具/MCP 约束，供 IDE 轮次组装使用

import { isMcpToolForServer } from '../../core/tools/mcp/mcpTools';

// info 智能体轮次配置（仅承载本轮生效的白名单字段）
export interface IdeAgentTurnProfile {
  // info 智能体标识
  agentId: string;
  // info 智能体显示名称
  name: string;
  // info 智能体专属系统提示词
  systemPrompt: string;
  // info 智能体偏好模型（空表示继承当前对话模型）
  modelRef: string | null;
  // info 禁用工具名单（按工具名精确匹配）
  disabledTools: string[];
  // info 可开放的 MCP 服务器名单（空表示不做限制）
  mcps: string[];
}

// info 归一化字符串数组：去空白、丢弃非字符串与空值、按首次出现去重
function normalizeStringList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== 'string') {
      continue;
    }
    const text = item.trim();
    if (!text || seen.has(text)) {
      continue;
    }
    seen.add(text);
    out.push(text);
  }
  return out;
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
  const systemPrompt =
    typeof record.systemPrompt === 'string' ? record.systemPrompt.trim() : '';
  const modelRef = typeof record.modelRef === 'string' ? record.modelRef.trim() : '';
  return {
    agentId,
    name: name || agentId,
    systemPrompt,
    modelRef: modelRef || null,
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

// info 应用智能体工具策略：按禁用名单（含能力别名）剔除工具，并按 MCP 白名单收敛外部工具
export function applyIdeAgentToolPolicy(
  tools: Record<string, unknown>,
  profile: Pick<IdeAgentTurnProfile, 'disabledTools' | 'mcps'>,
): void {
  const disabled = new Set<string>();
  for (const name of profile.disabledTools) {
    disabled.add(name);
    for (const alias of IDE_TOOL_ALIASES[name] ?? []) {
      disabled.add(alias);
    }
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
}

// info 解析本轮模型：智能体固定模型优先；模型引用为空时继承当前对话模型（可回退全局默认）
export function resolveIdeAgentModelId(
  explicitModelId: string | undefined,
  profile: IdeAgentTurnProfile | null,
): string | undefined {
  if (profile?.modelRef) {
    return profile.modelRef;
  }
  const explicit = typeof explicitModelId === 'string' ? explicitModelId.trim() : '';
  return explicit || undefined;
}
