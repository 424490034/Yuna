// info 记忆后端抽象类型（P3.3）：后端互斥，resolveMemoryBackend 每次只返回一个
// info 实现自持会话态（start 建立、clear 拆除）；commit() 代际门保证旧代提示不落库

// info 记忆后端 id（首批 off + local → mnemopi）
export type MemoryBackendId = 'off' | 'local' | 'mnemopi' | 'hindsight';

// info 后端运行状态（UI / 斜杠命令消费）
export interface MemoryBackendStatus {
  // info 后端 id
  backend: MemoryBackendId;
  // info 是否活跃
  active: boolean;
  // info 是否可写
  writable: boolean;
  // info 是否可检索
  searchable: boolean;
  // info 作用域描述
  scope?: string;
  // info 工作记忆条数
  workingCount?: number;
  // info 情景记忆条数
  episodicCount?: number;
  // info 最近写入内容摘要
  lastMemory?: string;
  // info 最近是否命中召回
  lastRecall?: boolean;
  // info 数据库路径（SQLite 后端）
  database?: string;
  // info 提示信息
  message?: string;
  // info 错误信息
  error?: string;
}

// info 检索选项
export interface MemoryBackendSearchOptions {
  // info 返回条数上限
  limit?: number;
  // info 尽力中止信号
  signal?: AbortSignal;
}

// info 检索条目
export interface MemoryBackendSearchItem {
  // info 条目 id
  id?: string;
  // info 正文
  content: string;
  // info 来源
  source?: string;
  // info 时间戳
  timestamp?: string;
  // info 相关度分
  score?: number;
}

// info 检索结果
export interface MemoryBackendSearchResult {
  // info 后端 id
  backend: MemoryBackendId;
  // info 查询词
  query: string;
  // info 命中条数
  count: number;
  // info 命中条目
  items: MemoryBackendSearchItem[];
  // info 提示信息
  message?: string;
}

// info 保存输入
export interface MemoryBackendSaveInput {
  // info 正文
  content: string;
  // info 上下文
  context?: string;
  // info 来源
  source?: string;
  // info 重要度
  importance?: number;
  // info 写入作用域（缺省当前项目；global 需显式开关放行）
  scope?: 'project' | 'global';
}

// info 保存结果
export interface MemoryBackendSaveResult {
  // info 后端 id
  backend: MemoryBackendId;
  // info 写入条数
  stored: number;
  // info 写入条目 id
  ids?: string[];
  // info 是否进入队列异步写入
  queued?: boolean;
  // info 提示信息
  message?: string;
}

// info 操作上下文（agent 目录 + 工作区）
export interface MemoryBackendOperationContext {
  // info agent 数据目录
  agentDir: string;
  // info 工作区根
  cwd: string;
}

// info 系统提示指令输入（options 对象承载子代理深度，避免位置参数超过 3 个）
export interface MemoryDeveloperInstructionsInput {
  // info agent 数据目录
  agentDir: string;
  // info 工作区根
  cwd: string;
  // info 设置快照
  settings?: Record<string, unknown>;
  // info 子代理深度（0 或缺省为主代理；大于 0 为子代理）
  taskDepth?: number;
}

// info 后端启动选项
export interface MemoryBackendStartOptions {
  // info 工作区根
  cwd: string;
  // info agent 数据目录
  agentDir: string;
  // info 子代理深度
  taskDepth: number;
  // info 设置快照
  settings?: Record<string, unknown>;
}

// info 记忆提示准备（commit 代际门：交付校验后同步提交；过期代/重复提交返回 false）
export interface MemoryPromptPreparation {
  // info 注入上下文的记忆片段
  context?: string;
  // info 本轮面向模型的变更提示（含后端簿记 details）
  notice?: { content: string; details: unknown };
  // info 同步提交（仅当前代首次成功；返回 false 表示已失效/已提交）
  commit(): boolean;
}

// info 记忆后端接口（各方法自包含会话态）
export interface MemoryBackend {
  // info 后端 id
  readonly id: MemoryBackendId;
  // info 启动（非抛出：失败仅记录，不阻断 agent 循环）
  start(options: MemoryBackendStartOptions): void | Promise<void>;
  // info 系统提示追加段（每次提示重建调用；taskDepth 由运行时从 start 传入）
  buildDeveloperInstructions(
    input: MemoryDeveloperInstructionsInput,
  ): Promise<string | undefined>;
  // info 清空持久化状态（/memory clear）
  clear(agentDir: string, cwd: string): Promise<void>;
  // info 强制立即固化/保留（/memory enqueue）
  enqueue(agentDir: string, cwd: string): Promise<void>;
  // info 结构化状态
  status?(context: MemoryBackendOperationContext): Promise<MemoryBackendStatus>;
  // info 显式检索
  search?(
    context: MemoryBackendOperationContext,
    query: string,
    options?: MemoryBackendSearchOptions,
  ): Promise<MemoryBackendSearchResult>;
  // info 显式保存
  save?(context: MemoryBackendOperationContext, input: MemoryBackendSaveInput): Promise<MemoryBackendSaveResult>;
  // info 轮首提示注入钩子（新会话首答唯一注入点）
  beforeAgentStartPrompt?(input: {
    promptText: string;
    signal?: AbortSignal;
  }): Promise<MemoryPromptPreparation | undefined>;
  // info 压缩摘要前拼接额外上下文（signal 随压缩取消，后端应尽早停止召回）
  preCompactionContext?(messages: readonly string[], signal?: AbortSignal): Promise<string | undefined>;
  // info 运行时应用后端自身设置变更
  applySettings?(changed: readonly string[]): Promise<void>;
}

// info 记忆提示代际（全局递增；新准备构造即开新代）
let memoryPromptGeneration = 0;

// info 开启新代并返回代次
function nextMemoryPromptGeneration(): number {
  memoryPromptGeneration += 1;
  return memoryPromptGeneration;
}

// info 取当前代次（代际门比较基准）
export function currentMemoryPromptGeneration(): number {
  return memoryPromptGeneration;
}

// info 构造记忆提示准备（代际门：仅当前代首次提交成功；重复提交或旧代提交返回 false）
export function createMemoryPromptPreparation(input: {
  // info 注入上下文
  context?: string;
  // info 变更提示
  notice?: { content: string; details: unknown };
}): MemoryPromptPreparation {
  const generation = nextMemoryPromptGeneration();
  let committed = false;
  return {
    ...(input.context !== undefined ? { context: input.context } : {}),
    ...(input.notice ? { notice: input.notice } : {}),
    commit(): boolean {
      // info 重复提交幂等拒绝
      if (committed) {
        return false;
      }
      // info 旧代失效：中间已开启更新代
      if (generation !== memoryPromptGeneration) {
        return false;
      }
      committed = true;
      return true;
    },
  };
}
