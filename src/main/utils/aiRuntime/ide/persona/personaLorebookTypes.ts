/**
 * personaLorebookTypes — 世界书归一、扫描与状态类型。
 *
 * 字段覆盖世界书的位置、选择性逻辑、概率、预算、递归与计时效果。
 */

/** 世界书位置枚举 */
export const LOREBOOK_POSITION = {
  /** 角色定义之前 */
  before: 0,
  /** 角色定义之后 */
  after: 1,
  /** 作者注释之前 */
  ANTop: 2,
  /** 作者注释之后 */
  ANBottom: 3,
  /** 历史深度插入 */
  atDepth: 4,
  /** 示例消息之前 */
  EMTop: 5,
  /** 示例消息之后 */
  EMBottom: 6,
  /** 命名出口 */
  outlet: 7,
} as const;

/** 世界书选择性逻辑 */
export const LOREBOOK_LOGIC = {
  /** 任一辅助键命中 */
  AND_ANY: 0,
  /** 并非全部辅助键命中 */
  NOT_ALL: 1,
  /** 没有任何辅助键命中 */
  NOT_ANY: 2,
  /** 全部辅助键命中 */
  AND_ALL: 3,
} as const;

/** 世界书位置值 */
export type LorebookPosition = (typeof LOREBOOK_POSITION)[keyof typeof LOREBOOK_POSITION];

/** 世界书选择性逻辑值 */
export type LorebookLogic = (typeof LOREBOOK_LOGIC)[keyof typeof LOREBOOK_LOGIC];

/** 世界书注入角色 */
export type LorebookRole = 'system' | 'user' | 'assistant';

/** 归一后的世界书条目 */
export interface LorebookEntry {
  /** 条目标识 */
  uid: string;
  /** 主关键词 */
  keys: string[];
  /** 辅助关键词 */
  secondaryKeys: string[];
  /** 条目正文 */
  content: string;
  /** 条目备注 */
  comment: string;
  /** 是否启用 */
  enabled: boolean;
  /** 是否常量激活 */
  constant: boolean;
  /** 是否启用辅助关键词 */
  selective: boolean;
  /** 辅助关键词逻辑 */
  selectiveLogic: LorebookLogic;
  /** 插入顺序（越大越先占预算） */
  order: number;
  /** 注入位置 */
  position: LorebookPosition;
  /** 深度插入距离 */
  depth: number;
  /** 注入角色 */
  role: LorebookRole;
  /** 触发概率（0-100） */
  probability: number;
  /** 是否启用概率 */
  useProbability: boolean;
  /** 大小写敏感（null 表示跟随全局） */
  caseSensitive: boolean | null;
  /** 全词匹配（null 表示跟随全局） */
  matchWholeWords: boolean | null;
  /** 分组评分（null 表示跟随全局） */
  useGroupScoring: boolean | null;
  /** 独立扫描深度（null 表示跟随世界书） */
  scanDepth: number | null;
  /** 互斥分组（逗号分隔） */
  group: string;
  /** 分组优先 */
  groupOverride: boolean;
  /** 分组权重 */
  groupWeight: number;
  /** 递归时不再参与 */
  preventRecursion: boolean;
  /** 递归扫描时排除 */
  excludeRecursion: boolean;
  /** 延迟到指定递归层级 */
  delayUntilRecursion: number;
  /** 粘性轮数 */
  sticky: number | null;
  /** 冷却轮数 */
  cooldown: number | null;
  /** 延迟轮数 */
  delay: number | null;
  /** 是否忽略预算 */
  ignoreBudget: boolean;
  /** 生成类型触发过滤 */
  triggers: string[];
  /** 内容装饰器 */
  decorators: string[];
  /** 是否扫描用户人设 */
  matchPersonaDescription: boolean;
  /** 是否扫描角色描述 */
  matchCharacterDescription: boolean;
  /** 是否扫描角色性格 */
  matchCharacterPersonality: boolean;
  /** 是否扫描角色深度提示 */
  matchCharacterDepthPrompt: boolean;
  /** 是否扫描场景 */
  matchScenario: boolean;
  /** 是否扫描作者备注 */
  matchCreatorNotes: boolean;
}

/** 归一后的世界书 */
export interface NormalizedLorebook {
  /** 世界书名称 */
  name: string;
  /** 条目列表 */
  entries: LorebookEntry[];
  /** 默认扫描深度 */
  scanDepth: number;
  /** 绝对 token 预算（null 表示按上下文比例） */
  tokenBudget: number | null;
  /** 是否启用递归 */
  recursive: boolean;
  /** 原始值 */
  original: unknown;
}

/** 计时效果区间 */
export interface LorebookTimedEffect {
  /** 起始轮次 */
  start: number;
  /** 结束轮次 */
  end: number;
  /** 聊天未推进时是否保留 */
  protected: boolean;
}

/** 线程级世界书状态 */
export interface LorebookThreadState {
  /** 当前轮次 */
  turn: number;
  /** 粘性效果 */
  sticky: Record<string, LorebookTimedEffect>;
  /** 冷却效果 */
  cooldown: Record<string, LorebookTimedEffect>;
  /** 最后更新时间 */
  updatedAt: number;
}

/** 世界书状态文件 */
export interface LorebookStateFile {
  /** 结构版本 */
  version: 1;
  /** 按线程保存的状态 */
  threads: Record<string, LorebookThreadState>;
}

/** 世界书全局扫描数据 */
export interface LorebookGlobalScanData {
  /** 用户人设描述 */
  personaDescription: string;
  /** 角色描述 */
  characterDescription: string;
  /** 角色性格 */
  characterPersonality: string;
  /** 角色深度提示 */
  characterDepthPrompt: string;
  /** 场景 */
  scenario: string;
  /** 作者备注 */
  creatorNotes: string;
}

/** 世界书扫描输入 */
export interface LorebookScanInput {
  /** 归一世界书 */
  lorebook: NormalizedLorebook;
  /** 最近消息（最新在前） */
  messages: string[];
  /** 全局扫描数据 */
  globalScanData: LorebookGlobalScanData;
  /** 角色名（宏替换） */
  charName: string;
  /** 用户称呼（宏替换） */
  userName: string;
  /** 当前轮次 */
  turn: number;
  /** 模型上下文窗口 */
  maxContextTokens: number;
  /** 线程状态（缺省为空状态） */
  state?: LorebookThreadState;
  /** 概率随机源（测试注入） */
  rng?: () => number;
}

/** 世界书命中条目 */
export interface LorebookMatchedEntry {
  /** 条目标识 */
  uid: string;
  /** 条目备注 */
  comment: string;
  /** 注入位置 */
  position: LorebookPosition;
  /** 深度距离 */
  depth: number;
  /** 注入角色 */
  role: LorebookRole;
  /** 插入顺序 */
  order: number;
  /** 命中正文 */
  content: string;
}

/** 深度注入条目 */
export interface LorebookDepthEntry {
  /** 深度距离 */
  depth: number;
  /** 注入角色 */
  role: 'user' | 'assistant';
  /** 注入正文 */
  content: string;
}

/** 世界书扫描结果 */
export interface LorebookScanResult {
  /** 命中条目 */
  matched: LorebookMatchedEntry[];
  /** 轮次上下文块 */
  blockText: string | null;
  /** 历史深度注入条目 */
  depthEntries: LorebookDepthEntry[];
  /** 更新后的线程状态 */
  state: LorebookThreadState;
  /** 是否触发预算溢出 */
  overflowed: boolean;
}

/** 世界书条目摘要 */
export interface LorebookEntrySummary {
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
  position: LorebookPosition;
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

/** 世界书摘要 */
export interface LorebookSummary {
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
  entries: LorebookEntrySummary[];
}
