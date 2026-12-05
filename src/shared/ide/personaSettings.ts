/**
 * personaSettings — 多人设共享类型（主进程与渲染层共用）。
 */

/** 人设来源 */
export type PersonaSource = 'manual' | 'card' | 'legacy';

/** 开源人设库标识 */
export type PersonaLibraryId = 'tavern' | 'agent-persona' | 'persona-manager';

/** 开源人设库展示定义 */
export interface PersonaLibraryDefinition {
  /** 库标识 */
  id: PersonaLibraryId;
  /** Tab 名称 */
  name: string;
  /** 库说明 */
  description: string;
}

/** 开源库 Tab 定义（仅保留可支持项） */
export const PERSONA_LIBRARIES: readonly PersonaLibraryDefinition[] = [
  {
    id: 'agent-persona',
    name: '人设作用域',
    description: '按工作区或线程分配人设，支持追加/替换注入；库内人设独立管理。',
  },
  {
    id: 'persona-manager',
    name: '人格管理',
    description: '全局默认人设与线程级覆盖，适合在不同会话间快速切换。',
  },
];

/** 人设注入方式 */
export type PersonaInjectionMode = 'append' | 'replace';

/** 工作区匹配方式 */
export type WorkspaceMatch = 'exact' | 'prefix' | 'contains' | 'regex';

/** 工作区匹配规则 */
export interface WorkspaceTarget {
  /** 匹配方式 */
  match: WorkspaceMatch;
  /** 匹配值 */
  value: string;
}

/** 人设摘要（注册表内条目） */
export interface PersonaSummary {
  /** 人设标识 */
  id: string;
  /** 展示名 */
  name: string;
  /** 是否启用（启用后才可被选择） */
  enabled: boolean;
  /** 来源 */
  source: PersonaSource;
  /** 排序权重（同具体度时越小越优先） */
  order: number;
  /** 工作区匹配规则 */
  targets: WorkspaceTarget[];
  /** 创建时间（毫秒） */
  createdAt: number;
  /** 更新时间（毫秒） */
  updatedAt: number;
  /** 所属开源库（主库人设缺省） */
  libraryId?: PersonaLibraryId;
  /** 是否只读内置条目 */
  readOnly?: boolean;
  /** 库内预设标识 */
  libraryPresetId?: string;
}

/** 人设注册表 */
/** 人设适用范围（哪些会话/运行时读取当前生效人设） */
export interface PersonaApplyScopes {
  /** IDE 会话 */
  ide: boolean;
  /** Harness 调度（superagent orchestrator/worker 轮） */
  harness: boolean;
  /** 其他运行时（openclaw/bot/team 等） */
  runtimes: boolean;
}

/** 适用范围默认值：IDE 与 Harness 都适用（其他运行时默认关闭） */
export const DEFAULT_PERSONA_APPLY_SCOPES: PersonaApplyScopes = {
  ide: true,
  harness: true,
  runtimes: false,
};

/** 人设注册表 */
export interface PersonaRegistry {
  /** 结构版本 */
  version: 1;
  /** 全局生效人设标识 */
  activePersonaId: string;
  /** 适用范围（读取当前生效人设的会话/运行时集合） */
  applyScopes: PersonaApplyScopes;
  /** SillyTavern 高级能力总开关 */
  stCompatEnabled: boolean;
  /** 修订号（参与提示词缓存指纹） */
  revision: number;
  /** 人设清单 */
  personas: PersonaSummary[];
  /** 线程级人设覆盖（threadId → personaId） */
  threadOverrides: Record<string, string>;
}

/** 人设文件键 */
export type PersonaFileName = 'IDENTITY' | 'SOUL' | 'AGENTS' | 'USER';

/** 人设文件集合 */
export type PersonaFileSet = Record<PersonaFileName, string>;

/** 角色卡容器类型 */
export type PersonaCardContainer = 'json' | 'png' | 'charx';

/** 角色卡模式元信息 */
export interface PersonaCardMode {
  /** 原始容器 */
  container: PersonaCardContainer;
  /** 卡片规范（chara_card_v1 / v2 / v3） */
  spec: string;
  /** 导入时间（毫秒） */
  importedAt: number;
  /** 原始容器文件名 */
  originalFile: string;
}

/** 角色卡摘要（预览与列表） */
export interface PersonaCardSummary {
  /** 角色名 */
  name: string;
  /** 容器 */
  container: PersonaCardContainer;
  /** 规范 */
  spec: string;
  /** 标签 */
  tags: string[];
  /** 简介 */
  description: string;
  /** 是否含世界书 */
  hasWorldBook: boolean;
  /** 世界书条目数 */
  worldBookEntries: number;
  /** 开场白数量 */
  greetingCount: number;
}

/** 人设档位字段（渲染层提交与展示） */
export interface PersonaBehaviorFields {
  /** 语气档位 */
  personality: string;
  /** 委派策略档位 */
  delegationBias: string;
  /** 身份介绍 */
  customIdentity: string;
  /** 自定义人设卡 */
  customPersona: string;
  /** agent 展示名 */
  agentName: string;
  /** 用户称呼 */
  userNickname: string;
  /** 性格补充 */
  personalityNote: string;
}

/** 人设配置形状（渲染层读写） */
export interface PersonaConfigShape extends PersonaBehaviorFields {
  /** 结构版本 */
  version: 1;
  /** 角色卡模式元信息（仅卡模式存在） */
  cardMode?: PersonaCardMode;
  /** 人设注入方式 */
  injectionMode?: PersonaInjectionMode;
}

/** 人设命中方式 */
export type PersonaMatchedBy = 'global' | 'workspace' | 'thread';

/** 人设清单响应 */
export interface PersonaListState {
  /** 注册表 */
  registry: PersonaRegistry;
  /** 当前生效人设标识 */
  effectivePersonaId: string;
  /** 命中方式 */
  matchedBy: PersonaMatchedBy;
}

/** 生效人设响应（对话框悬浮展示） */
export interface PersonaEffectiveState {
  /** 生效人设标识 */
  personaId: string;
  /** 命中方式 */
  matchedBy: PersonaMatchedBy;
  /** 生效人设摘要 */
  summary: PersonaSummary;
  /** 生效人设配置 */
  config: PersonaConfigShape;
}

/** 世界书条目摘要（设置页只读） */
export interface PersonaLorebookEntrySummary {
  /** 条目标识 */
  uid: string;
  /** 条目备注 */
  comment: string;
  /** 主关键词 */
  keys: string[];
  /** 辅助关键词 */
  secondaryKeys: string[];
  /** 是否启用 */
  enabled: boolean;
  /** 是否常量 */
  constant: boolean;
  /** 插入顺序 */
  order: number;
  /** 注入位置 */
  position: number;
  /** 深度距离 */
  depth: number;
  /** 互斥分组 */
  group: string;
  /** 粘性轮数 */
  sticky: number | null;
  /** 冷却轮数 */
  cooldown: number | null;
  /** 延迟轮数 */
  delay: number | null;
  /** 触发概率 */
  probability: number;
}

/** 世界书摘要（设置页只读） */
export interface PersonaLorebookSummary {
  /** 名称 */
  name: string;
  /** 条目总数 */
  entryCount: number;
  /** 启用条目数 */
  enabledCount: number;
  /** 默认扫描深度 */
  scanDepth: number;
  /** 绝对预算 */
  tokenBudget: number | null;
  /** 是否递归 */
  recursive: boolean;
  /** 条目摘要列表 */
  entries: PersonaLorebookEntrySummary[];
}

/** 世界书命中摘要（匹配预览） */
export interface PersonaLorebookMatchSummary {
  /** 条目标识 */
  uid: string;
  /** 条目备注 */
  comment: string;
  /** 注入位置 */
  position: number;
  /** 深度距离 */
  depth: number;
  /** 注入角色 */
  role: 'system' | 'user' | 'assistant';
  /** 插入顺序 */
  order: number;
  /** 命中正文 */
  content: string;
}
