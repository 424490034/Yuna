/**
 * agentBehaviorCore — agent 行为档位设置（persona 语气 / delegationBias 委派策略）
 *
 * 存储：IdeYunaSettingsStore 快照顶层 agentBehavior: { personality?, delegationBias? }
 * 读取：形状守卫 + 档位归一（非法值回落默认 default/gated = 零注入零漂移）
 */
import { readIdeSettingsFromDisk } from '../../../nodeServer/server/ideAsync/settingsRpc';

/** 语气档位（default = 不注入任何段） */
export type AgentPersonality = 'default' | 'friendly' | 'pragmatic';

/** 委派策略档位（gated = 默认行为不注入任何段） */
export type AgentDelegationBias = 'eager' | 'gated' | 'restrained';

/** 行为档位解析结果 */
export interface AgentBehavior {
  personality: AgentPersonality;
  delegationBias: AgentDelegationBias;
}

/** 归一个人档位（非法回落 default） */
function normalizePersonality(raw: unknown): AgentPersonality {
  return raw === 'friendly' || raw === 'pragmatic' ? raw : 'default';
}

/** 归一委派档位（非法回落 gated） */
function normalizeDelegationBias(raw: unknown): AgentDelegationBias {
  return raw === 'eager' || raw === 'restrained' ? raw : 'gated';
}

/** 形状守卫解析 agentBehavior 切片 */
function parseAgentBehavior(raw: unknown): AgentBehavior {
  const rec = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return {
    personality: normalizePersonality(rec.personality),
    delegationBias: normalizeDelegationBias(rec.delegationBias),
  };
}

/** 从 ide settings 磁盘快照读取行为档位（未配置返回默认档） */
export function readAgentBehavior(): AgentBehavior {
  const snapshot = readIdeSettingsFromDisk();
  return parseAgentBehavior(snapshot?.agentBehavior);
}

/** 写入端归一（面板提交值先归一再落盘） */
export function normalizeAgentBehavior(raw: unknown): AgentBehavior {
  return parseAgentBehavior(raw);
}
