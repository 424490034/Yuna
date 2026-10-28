/**
 * ideAgentProfileSettingsSource — 从 yuna settings.agent.subagents 读取智能体轮次配置。
 * 这是 AgentManager 配置的唯一持久化源；旧 SubagentRegistry 不再参与轮次装配。
 */

import { StoreStorageKey } from '../../../../consts';
import { getIdeYunaSettingsStore } from './ideYunaSettingsStore';
import {
  normalizeSubagent,
  type RuntimeSubagentDefinition,
} from '../subagents/subagentProfileCore';

/** 判断普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 读取 settings.agent 子域（兼容历史 agentCustomization 键） */
function readAgentSettingsDomain(): Record<string, unknown> {
  try {
    const snapshot = getIdeYunaSettingsStore().get(
      StoreStorageKey.IdeYunaSettingsStore,
    ) as Record<string, unknown> | undefined;
    if (!isRecord(snapshot)) {
      return {};
    }
    if (isRecord(snapshot.agent)) {
      return snapshot.agent;
    }
    // info 历史兼容：早期版本误用 agentCustomization 键存储
    return isRecord(snapshot.agentCustomization) ? snapshot.agentCustomization : {};
  } catch {
    return {};
  }
}

/** 读取并归一设置域子代理定义列表 */
export function readYunaSubagentDefinitions(): RuntimeSubagentDefinition[] {
  const raw = readAgentSettingsDomain().subagents;
  if (!Array.isArray(raw)) {
    return [];
  }
  const defs: RuntimeSubagentDefinition[] = [];
  for (const item of raw) {
    const def = normalizeSubagent(item, 'user');
    if (def) {
      defs.push(def);
    }
  }
  return defs;
}

/** 按 agentId 匹配定义：id → runtime.slug → name（大小写与空白归一） */
export function findYunaSubagentDefinition(
  agentId: string,
  defs: RuntimeSubagentDefinition[],
): RuntimeSubagentDefinition | null {
  const raw = agentId.trim();
  if (!raw) {
    return null;
  }
  const lower = raw.toLowerCase();
  const normalized = lower.replace(/\s+/g, '_');
  return (
    defs.find((def) => def.id.toLowerCase() === lower) ??
    defs.find((def) => def.runtime?.slug.toLowerCase() === lower) ??
    defs.find((def) => def.name.toLowerCase().replace(/\s+/g, '_') === normalized) ??
    null
  );
}

/** 将 yuna 定义映射为轮次归一函数可消费的扁平配置 */
export function toIdeAgentProfileConfig(
  def: RuntimeSubagentDefinition,
): Record<string, unknown> {
  const runtime = def.runtime;
  return {
    name: def.name,
    systemPrompt: def.instructions,
    // info 顶层 tools 是白名单；runtime.disabledTools 是黑名单，二者语义相反不可互相转换
    tools: def.tools,
    modelRef: def.model || null,
    planModelRef: runtime?.planModelRef ?? null,
    smallModelRef: runtime?.smallModelRef ?? null,
    permissionMode: runtime?.permissionMode ?? 'default',
    envVars: runtime?.envVars ?? {},
    maxTurns: runtime?.maxTurns ?? undefined,
    disabledTools: runtime?.disabledTools ?? [],
    mcps: runtime?.mcps ?? [],
  };
}

/** 按 agentId 读取设置域智能体配置（不存在返回 null，回退 IDE 默认行为） */
export async function loadYunaSubagentProfileConfig(
  agentId: string | undefined,
): Promise<Record<string, unknown> | null> {
  const id = typeof agentId === 'string' ? agentId.trim() : '';
  if (!id) {
    return null;
  }
  const def = findYunaSubagentDefinition(id, readYunaSubagentDefinitions());
  return def ? toIdeAgentProfileConfig(def) : null;
}
