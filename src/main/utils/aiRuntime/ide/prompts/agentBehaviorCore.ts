/**
 * agentBehaviorCore — agent 行为档位设置（persona 人设卡 / delegationBias 委派策略）
 *
 * 存储：IdeYunaSettingsStore 快照顶层 agentBehavior: { personality?, delegationBias?, customIdentity?, customPersona?, agentName?, userNickname?, personalityNote? }
 * 读取：形状守卫 + 档位归一（非法值回落默认 default/gated = 零注入零漂移）
 * 自定义：customIdentity（身份介绍一句话，前置注入）/ customPersona（自定义人设卡，≥10 字符时整体覆盖预设卡）
 * 名字体系：agentName（agent 展示名）/ userNickname（用户称呼，openclaw IDENTITY theme 式）
 * 性格微调：personalityNote（预设档基础上追加的性格补充，与预设卡拼接注入）
 */
/** 语气档位（default = 不注入任何段；非默认档为 openclaw 式结构化人设卡） */
export type AgentPersonality = 'default' | 'friendly' | 'pragmatic' | 'sweet' | 'professional' | 'funny' | 'cool';

/** 委派策略档位（gated = 默认行为不注入任何段；balanced 介于 eager 与 gated 之间） */
export type AgentDelegationBias = 'eager' | 'balanced' | 'gated' | 'restrained';

/** 行为档位解析结果 */
export interface AgentBehavior {
  personality: AgentPersonality;
  delegationBias: AgentDelegationBias;
  /** 身份介绍（一句话，非空时前置注入；openclaw IDENTITY theme 式） */
  customIdentity: string;
  /** 自定义人设卡（非空时整体覆盖预设卡；长度校验见常量） */
  customPersona: string;
  /** agent 展示名（非空时注入身份段"你是 {agentName}"） */
  agentName: string;
  /** 用户称呼（非空时注入身份段"称呼用户为 {userNickname}"） */
  userNickname: string;
  /** 性格微调补充（非空时与预设卡/customPersona 拼接注入） */
  personalityNote: string;
}

/** 自定义人设长度下限（低于该长度视为未书写完整人设，不注入） */
export const CUSTOM_PERSONA_MIN_CHARS = 10;

/** 自定义人设长度上限（防止 system 提示词无声膨胀） */
export const CUSTOM_PERSONA_MAX_CHARS = 32 * 1024;

/** 身份介绍长度上限（一句话语义，超长截断） */
const CUSTOM_IDENTITY_MAX_CHARS = 200;

/** agent 展示名长度上限（短名字语义） */
export const AGENT_NAME_MAX_CHARS = 30;

/** 用户称呼长度上限（短称呼语义） */
export const USER_NICKNAME_MAX_CHARS = 30;

/** 性格微调补充长度上限（一段话语义，防 system 膨胀） */
export const PERSONALITY_NOTE_MAX_CHARS = 500;

/** 归一个人档位（非法回落 default） */
function normalizePersonality(raw: unknown): AgentPersonality {
  return raw === 'friendly' ||
    raw === 'pragmatic' ||
    raw === 'sweet' ||
    raw === 'professional' ||
    raw === 'funny' ||
    raw === 'cool'
    ? raw
    : 'default';
}

/** 归一委派档位（合法值保留；非法回落默认 gated） */
function normalizeDelegationBias(raw: unknown): AgentDelegationBias {
  return raw === 'eager' || raw === 'balanced' || raw === 'restrained' ? raw : 'gated';
}

/**
 * 委派档位对应的内置提示词 key（gated 为默认档，不注入任何段）
 * @param bias 委派档位
 * @returns 提示词 key；gated 返回 null 表示零注入
 */
export function resolveDelegationPromptKey(bias: AgentDelegationBias): string | null {
  return bias === 'gated' ? null : `delegation.${bias}`;
}

/**
 * 归一可选文本字段（trim 后校验长度区间；非法置空串 = 不注入）
 * @param raw 原始值
 * @param minChars 最小长度（0 表示仅非空校验）
 * @param maxChars 最大长度
 */
function normalizeOptionalText(raw: unknown, minChars: number, maxChars: number): string {
  const text = typeof raw === 'string' ? raw.trim() : '';
  return text.length >= minChars && text.length <= maxChars ? text : '';
}

/** 形状守卫解析 agentBehavior 切片 */
function parseAgentBehavior(raw: unknown): AgentBehavior {
  const rec = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return {
    personality: normalizePersonality(rec.personality),
    delegationBias: normalizeDelegationBias(rec.delegationBias),
    customIdentity: normalizeOptionalText(rec.customIdentity, 0, CUSTOM_IDENTITY_MAX_CHARS),
    customPersona: normalizeOptionalText(rec.customPersona, CUSTOM_PERSONA_MIN_CHARS, CUSTOM_PERSONA_MAX_CHARS),
    agentName: normalizeOptionalText(rec.agentName, 0, AGENT_NAME_MAX_CHARS),
    userNickname: normalizeOptionalText(rec.userNickname, 0, USER_NICKNAME_MAX_CHARS),
    personalityNote: normalizeOptionalText(rec.personalityNote, 0, PERSONALITY_NOTE_MAX_CHARS),
  };
}

/** 从 ide settings 磁盘快照读取行为档位（未配置返回默认档） */
export function readAgentBehavior(): AgentBehavior {
  // info 惰性 require：settingsRpc 携带主进程完整启动链，静态引入会拖垮纯 Node 测试环境
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { readIdeSettingsFromDisk } = require('../../../nodeServer/server/ideAsync/settingsRpc') as {
    readIdeSettingsFromDisk: () => Record<string, unknown> | undefined;
  };
  const snapshot = readIdeSettingsFromDisk();
  return parseAgentBehavior(snapshot?.agentBehavior);
}

/** 写入端归一（面板提交值先归一再落盘；非法字段静默置空） */
export function normalizeAgentBehavior(raw: unknown): AgentBehavior {
  return parseAgentBehavior(raw);
}
