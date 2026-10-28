// info AgentManager 与 yuna settings.agent.subagents 的双向映射
// info 明确语义：顶层 tools 是工具白名单；runtime.disabledTools 是工具黑名单，两者不可互相转换
import {
  normalizeSubagentRuntime,
  type RuntimeSubagentRuntimeConfig,
} from '../../../../../../../main/utils/aiRuntime/ide/subagents/subagentRuntimeConfig';
import type { RuntimeSubagentDefinition } from '../../../../../../../main/utils/aiRuntime/ide/subagents/subagentProfileCore';
import type {
  CreateCustomAgentParams,
  SubagentConfig,
} from '../../../../../../../main/utils/aiRuntime/agents/subagents/types';

// info 页面使用的配置（在宿主子智能体类型上补充 yuna 源字段）
export type YunaAgentConfig = SubagentConfig & {
  // info yuna enabled 开关（内置启停直接写该字段）
  enabled?: boolean;
  // info 表单英文标识（runtime.slug 原值）
  slug?: string;
  // info yuna 工具白名单（只读展示/编辑时原样保留）
  tools?: string[];
  // info 归一后的 runtime 扩展配置
  yunaRuntime?: RuntimeSubagentRuntimeConfig | null;
};

// info 记忆作用域合法集合
const MEMORY_SCOPES: readonly RuntimeSubagentDefinition['memoryScope'][] = [
  'none',
  'user',
  'project',
  'local',
];

// info 判断普通对象
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// info 字符串宽松归一
function readString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

// info 字符串数组归一（兼容逗号串）
function readStringList(value: unknown): string[] {
  const rawList = typeof value === 'string' ? value.split(',') : Array.isArray(value) ? value : [];
  return rawList.map(readString).filter((item) => item.length > 0);
}

// info 归一单条 yuna 定义（缺 name 视为非法条目）
function toDefinition(raw: unknown): RuntimeSubagentDefinition | null {
  if (!isRecord(raw)) {
    return null;
  }
  const name = readString(raw.name);
  if (!name) {
    return null;
  }
  const scopeRaw = readString(raw.memoryScope) as RuntimeSubagentDefinition['memoryScope'];
  return {
    id: readString(raw.id) || name,
    name,
    description: readString(raw.description),
    instructions: readString(raw.instructions),
    memoryScope: MEMORY_SCOPES.includes(scopeRaw) ? scopeRaw : 'none',
    enabled: raw.enabled !== false,
    origin: 'user',
    model: readString(raw.model),
    tools: readStringList(raw.tools),
    thinkingLevel: readString(raw.thinkingLevel),
    // info runtime 对象优先，缺失字段回退扁平旧字段
    runtime: normalizeSubagentRuntime(raw.runtime, raw),
  };
}

// info 从 settings 快照读取子智能体列表（兼容 agentCustomization 旧键）
export function readYunaSubagentList(settings: unknown): RuntimeSubagentDefinition[] {
  if (!isRecord(settings)) {
    return [];
  }
  const domain = isRecord(settings.agent)
    ? settings.agent
    : isRecord(settings.agentCustomization)
      ? settings.agentCustomization
      : null;
  const raw = domain?.subagents;
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .map(toDefinition)
    .filter((item): item is RuntimeSubagentDefinition => item !== null);
}

// info yuna 定义 → 页面配置（含安全默认值）
export function toYunaAgentConfig(def: RuntimeSubagentDefinition): YunaAgentConfig {
  const runtime = def.runtime ?? null;
  return {
    id: def.id,
    name: def.name,
    source: def.id.startsWith('builtin:') ? 'builtin' : 'custom',
    avatar: runtime?.avatar || '🤖',
    description: def.description,
    systemPrompt: def.instructions,
    modelRef: def.model || null,
    planModelRef: runtime?.planModelRef ?? null,
    smallModelRef: runtime?.smallModelRef ?? null,
    permissionMode: runtime?.permissionMode ?? 'default',
    callableAsSubagent: runtime?.callableAsSubagent ?? true,
    apiCallable: runtime?.apiCallable ?? false,
    heartbeatEnabled: runtime?.heartbeatEnabled ?? false,
    heartbeatInterval: runtime?.heartbeatInterval ?? undefined,
    whenToCall: runtime?.whenToCall || def.description,
    memory: runtime?.memory
      ? {
          lastMessages: runtime.memory.lastMessages ?? undefined,
          workingMemory: runtime.memory.workingMemory,
          observationalMemory: runtime.memory.observationalMemory,
          semanticRecall: runtime.memory.semanticRecall,
        }
      : undefined,
    disabledTools: runtime?.disabledTools ?? [],
    mcps: runtime?.mcps ?? [],
    envVars: runtime?.envVars ?? {},
    maxTurns: runtime?.maxTurns ?? undefined,
    enabled: def.enabled,
    slug: runtime?.slug || def.id.replace(/^custom:/, ''),
    tools: def.tools,
    yunaRuntime: runtime,
  };
}

// info 页面表单参数 + 现有定义 → yuna 定义（编辑时保留未暴露字段）
export function buildYunaSubagent(
  params: CreateCustomAgentParams,
  existing?: RuntimeSubagentDefinition | null,
): RuntimeSubagentDefinition {
  const existingRuntime = existing?.runtime;
  const id = existing?.id ?? `custom:${params.slug}`;
  const slug = params.slug || existingRuntime?.slug || id.replace(/^custom:/, '');
  return {
    id,
    name: params.name,
    description: params.description?.trim() || existing?.description || params.whenToCall,
    instructions: params.systemPrompt,
    memoryScope: existing?.memoryScope ?? 'none',
    enabled: existing?.enabled ?? true,
    origin: 'user',
    model: params.modelRef ?? existing?.model ?? '',
    // info 工具白名单由 yuna 侧独立维护，表单只编辑 disabledTools 黑名单
    tools: existing?.tools ?? [],
    thinkingLevel: existing?.thinkingLevel ?? '',
    // info 表单字段是完整快照（未填写即清空）；仅未暴露字段从 existing 保留
    runtime: {
      slug,
      whenToCall: params.whenToCall,
      callableAsSubagent: params.callableAsSubagent ?? true,
      apiCallable: params.apiCallable ?? false,
      permissionMode: params.permissionMode ?? 'default',
      envVars: params.envVars ?? {},
      maxTurns: params.maxTurns ?? null,
      planModelRef: params.planModelRef ?? null,
      smallModelRef: params.smallModelRef ?? null,
      mcps: params.mcps ?? [],
      disabledTools: params.disabledTools ?? [],
      avatar: params.avatar ?? '🤖',
      heartbeatEnabled: params.heartbeatEnabled ?? false,
      heartbeatInterval: params.heartbeatEnabled ? (params.heartbeatInterval ?? 30) : null,
      memory: params.memory
        ? {
            lastMessages: params.memory.lastMessages ?? null,
            workingMemory: params.memory.workingMemory ?? true,
            observationalMemory: params.memory.observationalMemory ?? true,
            semanticRecall: params.memory.semanticRecall === true,
          }
        : null,
    },
  };
}

// info 切换启停（仅改 enabled，其余字段原样保留）
export function withSubagentEnabled(
  def: RuntimeSubagentDefinition,
  enabled: boolean,
): RuntimeSubagentDefinition {
  return { ...def, enabled };
}
