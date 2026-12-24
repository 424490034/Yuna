/**
 * Writing 模式（小说写作）共享类型：项目、大纲（章节 / 场景）、场景正文与生成任务。
 */

// 项目文件格式版本
export const WRITING_FORMAT = 1;

// 场景状态
export type WritingSceneStatus = 'idea' | 'beats' | 'draft' | 'revised';

// 写作项目
export interface WritingProject {
  format: number;
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  // 使用的模型；null 表示当前已加载的模型
  modelId: string | null;
}

// 场景
export interface WritingScene {
  id: string;
  title: string;
  // 本场景的计划 / 节拍
  beats: string;
  // 已写内容的摘要
  summary: string;
  status: WritingSceneStatus;
  // 目标字数
  targetWords: number | null;
  // 视角人物（设定条目 id）
  pov?: string | null;
  // 在场人物（设定条目 id）
  present?: string[];
  // 固定带上的设定条目 id
  sticky?: string[];
}

// 章节
export interface WritingChapter {
  id: string;
  title: string;
  // 章节分组标签，如「第一幕」
  act: string;
  summary: string;
  scenes: WritingScene[];
}

// 大纲
export interface WritingOutline {
  format: number;
  chapters: WritingChapter[];
}

// 项目列表条目
export interface WritingProjectSummary {
  id: string;
  title: string;
  updatedAt: number;
  chapterCount: number;
  sceneCount: number;
  wordCount: number;
}

// 项目完整状态
export interface WritingProjectState {
  project: WritingProject;
  outline: WritingOutline;
  // 场景 ID → 正文
  texts: Record<string, string>;
  // 设定集条目
  bible: WritingBibleEntry[];
  // 状态追踪事实
  state: WritingStateFact[];
  // guided 向导状态
  guided: WritingGuidedState;
  // 风格说明（style.md）
  style: string;
  // 自上次读取以来的外部改动（首次读取没有）
  changed?: WritingChange;
}

// 设定条目类型
export type WritingBibleKind = 'character' | 'place' | 'lore' | 'other';

// 设定集条目（角色 / 地点 / 背景等）
export interface WritingBibleEntry {
  // 文件 id（bible/<id>.md）
  id: string;
  name: string;
  kind: WritingBibleKind;
  aliases: string[];
  triggers: string[];
  // 0–100，越高越优先保留
  priority: number;
  // 是否每次请求都带上
  always: boolean;
  // Markdown 正文
  body: string;
  // front matter 解析问题
  problems: string[];
}

// 状态事实类型
export type WritingStateKind =
  | 'location'
  | 'knows'
  | 'carries'
  | 'condition'
  | 'relationship'
  | 'other';

// 一条状态事实
export interface WritingStateFact {
  // 'f' + 随机
  id: string;
  // 设定条目 id
  entity: string;
  kind: WritingStateKind;
  // 单行，1–300 字符
  value: string;
  // relationship 时的另一条目 id
  about: string | null;
  // 从哪个场景开始为真
  from: string;
  // 到哪个场景不再为真；null 表示仍为真
  until: string | null;
}

// 检查发现的问题类型
export type WritingFindingType = 'continuity' | 'character' | 'timeline' | 'pov' | 'tense' | 'other';

// 一条检查发现
export interface WritingCheckFinding {
  type: WritingFindingType;
  // 场景中的原文引用
  quote: string;
  // 问题说明
  problem: string;
  // 与什么冲突
  conflictsWith: string;
  // 修改建议
  suggestion: string;
  // 是否已被忽略
  dismissed?: boolean;
}

// 某个场景的检查结果
export interface WritingCheckResult {
  sceneId: string;
  findings: WritingCheckFinding[];
  checkedAt: number;
  // 检查时的正文指纹
  textHash?: string;
}

// 一条历史快照
export interface WritingHistoryItem {
  // 紧凑时间戳，如 20261122T101500
  stamp: string;
  // 快照相对路径
  snapshot: string;
  // 字节数
  bytes: number;
}

// 回收站里的写作项目
export interface WritingTrashItem {
  // 回收站条目 id
  id: string;
  // 原项目 id
  projectId: string;
  title: string;
  deletedAt: number;
  label: string;
}

// guided 向导步骤
export type WritingGuidedStep = 'settings' | 'chapters' | 'scenes' | 'write' | 'done';

// 自上次读取以来的外部改动
export interface WritingChange {
  // project.json 被改动
  project: boolean;
  // outline.json 被改动
  outline: boolean;
  // 被改动的场景正文 id
  scenes: string[];
}

// guided 向导的故事设定
export interface WritingGuidedSettings {
  genre: string;
  premise: string;
  tone: string;
  pov: string;
  style: string;
  // 故事长度（章节规模预设）
  length?: 'short' | 'novella' | 'novel';
  // 规划方式：先定章节再逐章场景 / 一次全定
  planning?: 'chapters' | 'full';
  // 章节数（1–100；null = 用长度默认值）
  chapters?: number | null;
  // 每章场景数（1–12；null = 用长度默认值）
  scenesPerChapter?: number | null;
  // 每场景字数（300–10000；null = 用长度默认值）
  wordsPerScene?: number | null;
  // 既定设定规则（每行一条，最多 50 条）
  canonRules?: string[] | null;
  // 跳过场景提问直接写作
  skipQuestions?: boolean | null;
  // 每轮提问数（1–8）
  questionsPerRound?: number | null;
  // 下一场景自动开始提问（默认开）
  autoQuestions?: boolean | null;
  // 起草方式：逐 beat / 一次成篇
  draftMethod?: 'beats' | 'whole' | null;
  // 规划模型（章节 / 场景 / 辅助）；缺省 = 项目模型
  planModelId?: string | null;
  // 书名作者
  bookAuthor?: string | null;
  // 书的语言标签
  bookLanguage?: string | null;
}

// guided 向导状态
export interface WritingGuidedState {
  step: WritingGuidedStep;
  settings: WritingGuidedSettings;
  // 正在规划场景的章节 id
  planningChapterId: string | null;
  // 正在写作的场景 id
  writingSceneId: string | null;
  updatedAt: number;
  // 幕规划（两阶段规划第一阶段；旧数据缺省为空）
  acts?: { title: string; intent: string }[];
}

// 生成的大纲章节提案
export interface WritingChapterProposal {
  title: string;
  summary: string;
}

// 生成的场景提案
export interface WritingSceneProposal {
  title: string;
  beats: string;
}

// 写作任务类型
export type WritingJobKind =
  | 'continue'
  | 'draft'
  | 'scene'
  | 'rewrite'
  | 'expand'
  | 'condense'
  | 'dialogue'
  | 'summarizeScene'
  | 'summarizeChapter';

// 全部写作任务类型
export const WRITING_JOB_KINDS: WritingJobKind[] = [
  'continue',
  'draft',
  'scene',
  'rewrite',
  'expand',
  'condense',
  'dialogue',
  'summarizeScene',
  'summarizeChapter',
];

// 写作任务状态
export type WritingJobStatus =
  | 'queued'
  | 'preparing'
  | 'writing'
  | 'done'
  | 'stopped'
  | 'error';

// 写作生成任务
export interface WritingJob {
  id: string;
  projectId: string;
  sceneId: string;
  kind: WritingJobKind;
  status: WritingJobStatus;
  // 模型生成的文本
  text: string;
  error: string | null;
  warnings: string[];
  startedAt: number;
  endedAt: number | null;
}

// 写入场景正文的请求
export interface WritingSaveSceneRequest {
  projectId: string;
  sceneId: string;
  text: string;
}
