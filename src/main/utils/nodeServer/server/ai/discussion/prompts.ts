// info 语音讨论提示词组装与 LLM JSON 输出容错解析（纯函数，无 IO 无依赖）
// info 全中文提示词：系统角色约束 / 深度附加 / Rail 上下文 / Rail 提取 / 变更检测 / Brief 收敛
import type {
  DiscussionDepth,
  DiscussionMessage,
  DiscussionRail,
} from '../../../../../../shared/ide/discussionSettings';

/** 讨论系统提示词消息形状（role 仅三种，content 为纯文本） */
export interface DiscussionPromptMessage {
  /** 消息角色 */
  role: 'system' | 'user' | 'assistant';
  /** 消息文本 */
  content: string;
}

/** 附件内容进入 LLM 上下文的截断上限（字） */
const ATTACHMENT_MAX_CHARS = 8000;

/** Depth=1 附加语（轻量讨论：少追问尽早总结） */
const DEPTH_1_GUIDE = '当前讨论深度为 1（轻量讨论）：少追问，尽早给出总结与结论。';

/** Depth=2 附加语（平衡追问与总结） */
const DEPTH_2_GUIDE = '当前讨论深度为 2（平衡）：追问与总结并重，模糊处追问，清晰处及时小结。';

/** Depth=3 附加语（多角度推演） */
const DEPTH_3_GUIDE =
  '当前讨论深度为 3（深入推演）：多角度推演、主动质疑潜在风险，收敛前复核此前被否定的选项。';

/**
 * 组装讨论系统提示词（口语化/无 Markdown/单轮 ≤150 字/主动追问 + 深度附加 + Rail 上下文）
 */
export function buildDiscussionSystemPrompt(depth: DiscussionDepth, rail: DiscussionRail): string {
  const depthGuide =
    depth === 1 ? DEPTH_1_GUIDE : depth === 3 ? DEPTH_3_GUIDE : DEPTH_2_GUIDE;
  return [
    '你是设计研讨伙伴，与用户围绕当前工作进行口语化讨论。',
    '要求：',
    '- 全程口语化短句，像面对面聊天，不写书面长段。',
    '- 不使用任何 Markdown 格式（不用标题、列表、加粗、代码块）。',
    '- 单轮回复不超过 150 字。',
    '- 对模糊点主动追问澄清；用户明确表达的决定记录为「你已明确」的口径。',
    '- 你可以调用 webSearch（网页搜索）和 webFetch（抓取指定网址）工具查询外部资料；'
    + '涉及最新动态、版本、事实核查或用户明确要求查询时使用，搜索后用口语转述要点并提及信息来源网站名。',
    depthGuide,
    '当前讨论状态（延续这些语境，不要重复询问已知信息）：',
    `- 当前焦点：${rail.focus || '未锁定'}`,
    `- 根问题：${rail.rootQuestion || '未锁定'}`,
    `- 你已明确：${rail.you || '暂无'}`,
    `- 当前理解：${rail.understanding || '暂无'}`,
  ].join('\n');
}

/** 按句子终止符切分文本（spokenUntilSentence 截断的近似实现） */
function splitSentences(text: string): string[] {
  const parts: string[] = [];
  /** 当前累积句 */
  let current = '';
  for (const ch of text) {
    current += ch;
    if ('。！？!?；;'.includes(ch)) {
      parts.push(current);
      current = '';
    }
  }
  // info 无终止符残余作为末句保留
  if (current.trim().length > 0) {
    parts.push(current);
  }
  return parts;
}

/** 将单条消息转为 LLM 文本：纯文本直出；file 展开附件块；text+attachment 同传时正文后接附件内容 */
function messageToContent(msg: DiscussionMessage): string {
  if (msg.kind === 'file' && msg.attachment) {
    // info file 消息：附件名 + 内容（前 8000 字截断）
    return `[附件] ${msg.attachment.name}\n${msg.attachment.content.slice(0, ATTACHMENT_MAX_CHARS)}`;
  }
  if (msg.attachment) {
    // info text+attachment 同传（Task 6 修复）：正文 + [附件] 名行 + 内容，避免附件正文丢失；名行已含在 text 末尾时不重复
    const header = `[附件] ${msg.attachment.name}`;
    const head = msg.text.endsWith(header) ? msg.text : `${msg.text}\n${header}`;
    return `${head}\n${msg.attachment.content.slice(0, ATTACHMENT_MAX_CHARS)}`;
  }
  return msg.text;
}

/** Rail 上下文摘要块（消息尾注入，让模型延续最新语境） */
export function railSummaryBlock(rail: DiscussionRail): string {
  return [
    '[当前讨论状态]',
    `- 当前焦点：${rail.focus || '未锁定'}`,
    `- 根问题：${rail.rootQuestion || '未锁定'}`,
    `- 你已明确：${rail.you || '暂无'}`,
    `- 当前理解：${rail.understanding || '暂无'}`,
  ].join('\n');
}

/**
 * 组装对话消息数组（LLM 输入：剥离 discarded/spokenUntil 边界后的历史 + Rail 注入的 user 尾块）
 * @param messages 会话历史（含本轮用户消息）
 * @param rail 当前 Rail（传入时在末尾追加 [当前讨论状态] user 尾块；缺省仅输出历史）
 */
export function buildDiscussionMessages(
  messages: DiscussionMessage[],
  rail?: DiscussionRail,
): DiscussionPromptMessage[] {
  const out: DiscussionPromptMessage[] = [];
  for (const msg of messages) {
    // info 被打断残句不进上下文
    if (msg.discarded) {
      continue;
    }
    let content = messageToContent(msg);
    // info AI 消息按已播句边界截断（打断后只保留用户实际听到的部分）
    if (msg.role === 'assistant' && msg.spokenUntilSentence && msg.spokenUntilSentence > 0) {
      const sentences = splitSentences(content);
      content = sentences.slice(0, msg.spokenUntilSentence).join('');
    }
    if (content.trim().length === 0) {
      continue;
    }
    out.push({ role: msg.role, content });
  }
  // info Rail 上下文尾块：最新讨论状态注入，帮助模型延续语境
  if (rail) {
    out.push({ role: 'user', content: railSummaryBlock(rail) });
  }
  return out;
}

/**
 * 组装 Rail 提取提示词（要求纯 JSON 输出）
 */
export function buildRailExtractionPrompt(currentRail: DiscussionRail): string {
  return [
    '基于以上对话，提取当前讨论状态 Rail，只输出 JSON，不要任何解释或代码围栏。',
    '字段定义：',
    '- focus：当前工作焦点',
    '- rootQuestion：根问题（尚未收敛时输出「未锁定」）',
    '- you：用户已明确的内容（决定/否定项/非目标/评价标准）',
    '- understanding：当前理解（候选方案与证据）',
    '- advice：建议与下一步',
    '- persisted：固定输出 false',
    `当前 Rail（参考延续）：${JSON.stringify(currentRail)}`,
  ].join('\n');
}

/**
 * 组装根问题变更检测提示词（要求纯 JSON：{changed: boolean, newQuestion: string}）
 */
export function buildChangeDetectionPrompt(rootQuestion: string): string {
  return [
    '以上对话是设计研讨记录。判断讨论的根问题是否已发生实质变更。',
    `当前根问题：${rootQuestion}`,
    '只输出 JSON：{"changed": boolean, "newQuestion": "变更后的根问题（未变更时输出空字符串）"}，不要任何解释。',
  ].join('\n');
}

/** Brief 八节固定标题契约（顺序固定，缺节允许标注「未提取」） */
const BRIEF_SECTIONS: readonly string[] = [
  '### 1. 目标与边界（Human Frame）',
  '### 2. 根问题（Root Question）',
  '### 3. 用户已明确（User Decisions）',
  '### 4. 当前理解（Current Understanding）',
  '### 5. 候选方案（Options）',
  '### 6. 风险与否定项（Risks & Rejected）',
  '### 7. 建议与下一步（Advice & Next Steps）',
  '### 8. 待澄清（Open Questions）',
];

/**
 * 组装 Design Brief 收敛提示词（8 节 Markdown 契约）
 */
export function buildBriefPrompt(sessionId: string, depth: DiscussionDepth, elapsedSec: number): string {
  return [
    '以下是对话历史。请将本次设计研讨收敛为 Design Brief，Markdown 输出。',
    `会话 id：${sessionId}`,
    `讨论深度：${depth}`,
    `已进行：${elapsedSec} 秒`,
    '固定 8 节标题（顺序不变；某节无内容时写「未提取」）：',
    ...BRIEF_SECTIONS,
    '要求：只依据对话内容，不虚构；语言简洁；每节 3 行以内。',
  ].join('\n');
}

/** 剥 LLM 输出中的代码围栏（```json / ``` 包裹） */
function stripCodeFence(text: string): string {
  const fenced = text.trim().match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced && fenced[1] !== undefined ? fenced[1].trim() : text.trim();
}

/** 从文本中截取首个 JSON 对象片段（前后噪声容错） */
function extractJsonBlock(text: string): string {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) {
    return text.slice(start, end + 1);
  }
  return text;
}

/**
 * 从 LLM 输出解析 Rail JSON（容错：解析失败返回 null；剥 ```json 围栏）
 */
export function parseRailJson(text: string): DiscussionRail | null {
  try {
    const raw = JSON.parse(extractJsonBlock(stripCodeFence(text))) as Partial<DiscussionRail>;
    if (
      typeof raw.focus !== 'string' ||
      typeof raw.rootQuestion !== 'string' ||
      typeof raw.you !== 'string' ||
      typeof raw.understanding !== 'string' ||
      typeof raw.advice !== 'string'
    ) {
      return null;
    }
    return {
      focus: raw.focus,
      rootQuestion: raw.rootQuestion,
      you: raw.you,
      understanding: raw.understanding,
      advice: raw.advice,
      persisted: false,
    };
  } catch {
    return null;
  }
}

/**
 * 从 LLM 输出解析变更检测 JSON（容错：解析失败返回 null）
 */
export function parseChangeDetection(text: string): { changed: boolean; newQuestion: string } | null {
  try {
    const raw = JSON.parse(extractJsonBlock(stripCodeFence(text))) as {
      changed?: unknown;
      newQuestion?: unknown;
    };
    if (typeof raw.changed !== 'boolean' || typeof raw.newQuestion !== 'string') {
      return null;
    }
    return { changed: raw.changed, newQuestion: raw.newQuestion };
  } catch {
    return null;
  }
}
