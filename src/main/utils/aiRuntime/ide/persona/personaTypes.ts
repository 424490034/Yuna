/**
 * personaTypes — 主进程侧人设类型。
 *
 * 注册表、文件与摘要类型来自共享层；配置复用 agentBehavior 字段。
 */
import type { AgentBehavior } from '../prompts/agentBehaviorCore';
import type {
  PersonaCardMode,
  PersonaFileSet,
  PersonaInjectionMode,
  PersonaMatchedBy,
  PersonaSummary,
} from '../../../../../shared/ide/personaSettings';

export { PERSONA_LIBRARIES } from '../../../../../shared/ide/personaSettings';

export type {
  PersonaApplyScopes,
  PersonaCardContainer,
  PersonaCardMode,
  PersonaCardSummary,
  PersonaFileSet,
  PersonaFileName,
  PersonaInjectionMode,
  PersonaLibraryId,
  PersonaListState,
  PersonaMatchedBy,
  PersonaRegistry,
  PersonaSource,
  PersonaSummary,
  WorkspaceMatch,
  WorkspaceTarget,
} from '../../../../../shared/ide/personaSettings';

export { DEFAULT_PERSONA_APPLY_SCOPES } from '../../../../../shared/ide/personaSettings';

/** 人设配置 */
export interface PersonaConfig extends AgentBehavior {
  /** 结构版本 */
  version: 1;
  /** 角色卡模式元信息（仅卡模式存在） */
  cardMode?: PersonaCardMode;
  /** 人设注入方式 */
  injectionMode?: PersonaInjectionMode;
}

/** 生效人设解析结果 */
export interface EffectivePersona {
  /** 生效人设标识 */
  personaId: string;
  /** 注册表修订号 */
  revision: number;
  /** 生效人设摘要 */
  summary: PersonaSummary;
  /** 生效人设配置 */
  config: PersonaConfig;
  /** 生效人设文件 */
  files: PersonaFileSet;
  /** 命中方式：线程覆盖、全局生效或工作区规则 */
  matchedBy: PersonaMatchedBy;
  /** SillyTavern 高级能力总开关 */
  stCompatEnabled: boolean;
}
