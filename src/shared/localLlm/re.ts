/**
 * Reverse engineering 模式的共享类型：REA 工具信息、会话与消息。
 */

// 可用的 REA 工具
export interface ReToolInfo {
  serverId: string;
  serverName: string;
  // 工具名（如 rea__open_binary）
  name: string;
  description: string;
  // JSON Schema
  inputSchema: unknown;
}

// 工具调用
export interface ReToolCall {
  id: string;
  name: string;
  // JSON 字符串
  arguments: string;
}

// 会话消息
export interface ReMessage {
  role: 'user' | 'assistant' | 'tool';
  content: string;
  // assistant 的工具调用
  toolCalls?: ReToolCall[];
  // tool 消息对应的调用 id
  toolCallId?: string;
  // tool 消息的工具名
  name?: string;
  // assistant 消息的模型 ID
  model?: string;
  createdAt: number;
}

// 会话结果
export type ReOutcome = 'unrated' | 'solved' | 'partial' | 'failed';

// RE 会话
export interface ReSession {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  modelId: string | null;
  messages: ReMessage[];
  // 分析目标（文件或文件夹）
  target: string;
  // 目标说明
  goal: string;
  // 结果
  outcome: ReOutcome;
  // 笔记
  notes: string;
  // 克隆会话信息（普通会话没有）
  clone?: ReClone | null;
}

// 克隆会话：把目标的一部分或全部重写为 outputDir 里的新代码
export interface ReClone {
  // pieces = 只克隆指定部分；full = 整个程序
  scope: 'pieces' | 'full';
  // 要重建的部分（pieces），或保留 / 略去的说明（full）
  details: string;
  // 新代码语言；'' = 模型自己选
  language: string;
  // 输出目录：write_file 唯一可写的地方
  outputDir: string;
}

// 克隆起手式（填入说明框）
export const CLONE_PIECES: { label: string; text: string }[] = [
  { label: '文件格式', text: '读取与写回其数据 / 存档文件的代码：读者与写者要产出逐字节一致的文件。' },
  { label: '网络协议', text: '它的网络协议：一个发送并解析相同消息的客户端，帧结构、编码与校验一致。' },
  { label: '核心算法', text: '它的核心算法（哈希、校验和、压缩、加密或密钥派生），相同输入得到相同输出。' },
  { label: '授权逻辑', text: '它的授权或序列号校验，用相同的接受 / 拒绝行为重新实现。' },
  { label: '配置与命令行', text: '它如何读取配置文件、注册表键、环境变量与命令行开关，各自影响什么。' },
  { label: '单个函数', text: '地址 0x…（或名为 …）的函数，连同得到相同结果所需的一切被调用代码。' },
];

// 可选语言（'' = 让模型决定）
export const CLONE_LANGUAGES = ['', 'C', 'C++', 'C#', 'Rust', 'Go', 'Python', 'TypeScript', 'Java'];

// 克隆会话追加到 RE 系统提示的部分
export function clonePrompt(c: ReClone): string {
  const lang =
    c.language || '原程序所用的语言（能判断的话；否则选最合适的语言）';
  const what =
    c.scope === 'full'
      ? '整个程序：相同的功能、输入、输出、文件格式与行为，组织成一个可以交给别人维护的真实项目'
      : '仅用户指定的部分，做成一个有公开接口的独立小项目，供应用其余部分调用';
  return `这是一次克隆会话。除了解释目标程序，你还要重建${what}，用${lang}书写。

克隆方法：
- 先研究。找到每个要重建行为背后的代码，记下它的输入、输出、常量、格式、错误分支与边界情况。
- 写全新的、可读的源码来复现相同行为：清晰的命名、必要处注释、正常的项目结构。不要把反编译输出直接粘贴进来。
- 只用 write_file 写文件，路径相对输出目录（${c.outputDir}）。read_file 读回你写过的内容。大文件用 append 分片写。
- 持续更新输出目录里的 NOTES.md：找到了什么（含地址）、完成了什么、还差什么。上下文变长时早期消息会被压缩，NOTES.md 是你的记事本。
- 写一个 README.md：如何构建与运行克隆、哪些行为已复现、哪些是猜测或未完成。找到的测试向量一并写上。
- 证据不足时，在代码和 README 里说明，不要编造行为。

完成时不要写 ANSWER 行。总结你构建了哪些文件、各自做什么、忠实度如何、还差什么。`;
}

// 克隆会话的第一条用户消息
export function cloneFirstMessage(c: ReClone, target: string): string {
  const details = c.details.trim();
  const head = c.scope === 'full' ? `完整克隆 ${target}。` : `克隆 ${target} 的以下部分：`;
  const body = c.scope === 'full' ? (details ? `\n\n说明：${details}` : '') : `\n\n${details}`;
  return `${head}${body}\n\n把新代码写到 ${c.outputDir}${c.language ? `，使用 ${c.language}` : ''}。`;
}

// 会话列表条目
export interface ReSessionSummary {
  id: string;
  title: string;
  updatedAt: number;
  messageCount: number;
  outcome: ReOutcome;
  target: string;
}

// 会话轨迹摘要
export interface ReTraceInfo {
  sessionId: string;
  // 模型回复次数
  responses: number;
  // 请求工具的次数
  toolRounds: number;
  // 使用过的模型
  models: string[];
  bytes: number;
  updatedAt: number;
}

// 会话种类（总览用）
export type ReKind = 'analyse' | 'clone-pieces' | 'clone-full';

// 总览里的一条会话
export interface ReOverviewSession {
  id: string;
  title: string;
  kind: ReKind;
  target: string;
  outcome: ReOutcome;
  responses: number;
  toolRounds: number;
  models: string[];
  updatedAt: number;
}

// RE 总览（供其它界面读取）
export interface ReOverview {
  object: 'local-llm.re.overview';
  sessions: ReOverviewSession[];
  counts: {
    total: number;
    unrated: number;
    solved: number;
    partial: number;
    failed: number;
    clone: number;
    toolRounds: number;
  };
  models: { model: string; sessions: number }[];
  recording: boolean;
}

// 会话可更新的字段
export interface ReSessionPatch {
  title?: string;
  modelId?: string | null;
  target?: string;
  goal?: string;
  outcome?: ReOutcome;
  notes?: string;
}

// 发送一条消息的请求
export interface ReChatRequest {
  sessionId: string;
  text: string;
}

// 发送消息的结果
export interface ReChatResponse {
  session: ReSession;
  // 最后一条助手文本
  reply: string;
  // 本轮调用过的工具名
  toolsUsed: string[];
}
