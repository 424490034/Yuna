import type {
  AgentAssistantPayload,
} from '../../../aiRuntime/ide/chat/structuredAssistantCore';
import { parseAgentAssistantPayload } from '../../../aiRuntime/ide/chat/structuredAssistantCore';

/** 线程行摘要（形状与渲染层 ThreadInfo 侧栏消费字段一致） */
export type ThreadRowSummary = {
  /** 非系统可见消息条数 */
  previewCount: number;
  /** 是否存在有实际文本的用户消息 */
  hasUserMessages: boolean;
  /** 末条为用户且其后无助手回复 → 进行中 / 草稿样式 */
  isAwaitingReply: boolean;
  /** 末条助手是否含可解析的文件改动（写工具调用或 diff 围栏） */
  hasAgentDiff: boolean;
  additions: number;
  deletions: number;
  /** 去重后的触碰文件相对路径（按首次出现顺序） */
  filePaths: string[];
  /** 改动条目数（路径解析失败时仍用于「N Files」） */
  fileCount: number;
  /** 副标题：无 diff 时用助手/用户首行摘要 */
  subtitleFallback: string;
};

/** 摘要输入消息（宽松形状：与 ideAsync 快照消息兼容，容忍 system 角色） */
export type SummaryInputMessage = {
  role: string;
  content: string;
  // info 语音讨论 Brief 卡片消息标记（不参与末条可见消息/待回复判定）
  meta?: { voiceBrief?: unknown };
};

/** 侧栏消息上下文（轻扫描产物，供签名与摘要共用） */
type SidebarMessageContext = {
  previewCount: number;
  hasUserMessages: boolean;
  lastVisible?: SummaryInputMessage;
  previousVisible?: SummaryInputMessage;
  lastAssistantRaw: string;
};

/** 缓存条目（签名指纹 + 摘要 + LRU 访问时钟） */
type SummaryCacheEntry = {
  threadId: string;
  signature: string;
  summary: ThreadRowSummary;
  accessedAt: number;
};

/** 摘要结果（cacheHit 供调用方统计与批量让出事件循环） */
export type SummaryResult = {
  summary: ThreadRowSummary;
  cacheHit: boolean;
};

/** 首行截断（超长以省略号收尾） */
function firstLine(text: string, maxLen: number): string {
  const line = text.replace(/\r\n/g, '\n').split('\n')[0]?.trim() ?? '';
  return line.length > maxLen ? `${line.slice(0, maxLen)}…` : line;
}

/** 摘要缓存（本方单存储形态：threadId 全局唯一，无需按工作区分域） */
const summaryCache = new Map<string, SummaryCacheEntry>();

/** 缓存上限：多工作区侧栏同时回显时不无界增长 */
const SUMMARY_CACHE_MAX = 2_000;
/** LRU 访问时钟（单调递增） */
let summaryCacheAccessClock = 0;

// diff 扫描只看消息末尾 N 个字符：最近的 diff 在末尾，扫全文对长消息代价极高。
const DIFF_SCAN_MAX_CHARS = 30_000;
// subtitle 只取消息开头 N 个字符即可提取首行。
const SUBTITLE_HEAD_MAX_CHARS = 2_000;
// 用户副标题指纹取样长度。
const USER_SUBTITLE_SIGNATURE_CHARS = 512;
// 超长结构化消息跳过 JSON 解析（解析开销失控风险），直接走围栏回退扫描。
const STRUCTURED_PARSE_MAX_CHARS = 200_000;

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;
const NON_WHITESPACE_RE = /\S/;

/** 写工具集合（与渲染层 WRITE_TOOLS 一致） */
const WRITE_TOOLS = new Set(['Edit', 'str_replace', 'Write', 'write_to_file']);

/** 文件路径参数候选键（与渲染层 FILE_PATH_ARG_KEYS 一致） */
const FILE_PATH_ARG_KEYS = [
  'file_path',
  'path',
  'filePath',
  'filepath',
  'filename',
  'target_file',
  'targetFile',
  'target_path',
  'targetPath',
] as const;

/** 旧文本参数候选键（与渲染层 OLD_STRING_ARG_KEYS 一致） */
const OLD_STRING_ARG_KEYS = ['old_string', 'old_str', 'oldString', 'oldStr'] as const;

/** 新文本参数候选键（与渲染层 NEW_STRING_ARG_KEYS 一致） */
const NEW_STRING_ARG_KEYS = ['new_string', 'new_str', 'newString', 'newStr'] as const;

/** 是否存在可见文本（侧栏 hasUserMessages 判定） */
function hasVisibleUserText(text: string): boolean {
  return NON_WHITESPACE_RE.test(text);
}

/** 单遍轻扫描：只看角色与内容引用，不解析内容结构 */
function collectSidebarMessageContext(messages: SummaryInputMessage[]): SidebarMessageContext {
  let previewCount = 0;
  let hasUserMessages = false;
  let lastVisible: SummaryInputMessage | undefined;
  let previousVisible: SummaryInputMessage | undefined;
  let lastAssistantRaw = '';

  for (const message of messages) {
    if (message.role === 'system') {
      continue;
    }
    previewCount += 1;
    // info 语音讨论 Brief 卡片：计入可见内容但不作为末条用户轮次（避免侧栏误标待回复/副标题丢失）
    if (message.role === 'user' && message.meta?.voiceBrief != null) {
      hasUserMessages = true;
      continue;
    }
    if (message.role === 'user' && !hasUserMessages && hasVisibleUserText(message.content)) {
      hasUserMessages = true;
    }
    previousVisible = lastVisible;
    lastVisible = message;
    if (message.role === 'assistant') {
      lastAssistantRaw = message.content;
    }
  }

  return {
    previewCount,
    hasUserMessages,
    lastVisible,
    previousVisible,
    lastAssistantRaw,
  };
}

/** FNV-1a 单字符推进 */
function updateFnvHash(hash: number, charCode: number): number {
  hash ^= charCode;
  return Math.imul(hash, FNV_PRIME) >>> 0;
}

/** FNV-1a 区间推进 */
function updateFnvHashWithSlice(hash: number, text: string, start: number, end: number): number {
  for (let i = start; i < end; i++) {
    hash = updateFnvHash(hash, text.charCodeAt(i));
  }
  return hash;
}

/** 有界文本指纹（头尾取样 + 长度前缀；头尾覆盖全文时单段推进） */
function boundedTextFingerprint(text: string, headChars: number, tailChars: number): string {
  const len = text.length;
  const safeHead = Math.max(0, Math.min(headChars, len));
  const safeTail = Math.max(0, Math.min(tailChars, len));
  let hash = FNV_OFFSET;

  if (len <= safeHead + safeTail) {
    hash = updateFnvHashWithSlice(hash, text, 0, len);
  } else {
    hash = updateFnvHashWithSlice(hash, text, 0, safeHead);
    hash = updateFnvHash(hash, 0);
    hash = updateFnvHashWithSlice(hash, text, len - safeTail, len);
  }

  return `${len}:${hash.toString(36)}`;
}

/** 用户消息副标题指纹（只看开头取样段） */
function userSubtitleFingerprint(message: SummaryInputMessage | undefined): string {
  if (!message || message.role !== 'user') {
    return '';
  }
  return boundedTextFingerprint(message.content, USER_SUBTITLE_SIGNATURE_CHARS, 0);
}

/** 摘要签名（输入轻微变化即失效缓存，避免陈旧摘要） */
function buildSummarySignature(context: SidebarMessageContext): string {
  const last = context.lastVisible;
  const prev = context.previousVisible;
  const assistantFingerprint = context.lastAssistantRaw
    ? boundedTextFingerprint(context.lastAssistantRaw, SUBTITLE_HEAD_MAX_CHARS, DIFF_SCAN_MAX_CHARS)
    : '';
  return [
    context.previewCount,
    context.hasUserMessages ? 1 : 0,
    last?.role ?? '',
    userSubtitleFingerprint(last),
    prev?.role ?? '',
    userSubtitleFingerprint(prev),
    assistantFingerprint,
  ].join('|');
}

/** 缓存超限时按 accessedAt 淘汰最旧条目 */
function enforceSummaryCacheLimit(): void {
  while (summaryCache.size > SUMMARY_CACHE_MAX) {
    let oldestKey: string | null = null;
    let oldestAccess = Number.POSITIVE_INFINITY;
    for (const [key, entry] of summaryCache) {
      if (entry.accessedAt < oldestAccess) {
        oldestAccess = entry.accessedAt;
        oldestKey = key;
      }
    }
    if (!oldestKey) {
      return;
    }
    summaryCache.delete(oldestKey);
  }
}

/** 首个字符串参数（按候选键顺序取第一个非空 string） */
function firstStringArg(args: Record<string, unknown>, keys: readonly string[]): string {
  for (const key of keys) {
    const value = args[key];
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }
  return '';
}

/** 按行计数（与渲染层 countLines 语义一致） */
function countLines(s: string): number {
  if (!s) return 0;
  return s.split('\n').length;
}

/** 统一 diff 块内 +/- 行统计（排除 +++/--- 头） */
function countDiffLinesInChunk(chunk: string): { add: number; del: number } {
  let add = 0;
  let del = 0;
  for (const line of chunk.split('\n')) {
    if (line.startsWith('+++') || line.startsWith('---')) {
      continue;
    }
    if (line.startsWith('+')) {
      add += 1;
    } else if (line.startsWith('-')) {
      del += 1;
    }
  }
  return { add, del };
}

/** 从统一 diff 块解析目标相对路径（+++ b/<path> 行；/dev/null 返回 null） */
function extractDiffRelPath(chunk: string): string | null {
  for (const line of chunk.split('\n')) {
    if (line.startsWith('+++ ')) {
      const raw = line.slice(4).trim();
      if (!raw || raw === '/dev/null') {
        return null;
      }
      const stripped = raw.replace(/^b\//, '').replace(/\t.*$/, '').trim();
      return stripped || null;
    }
  }
  return null;
}

/** 路径归一化（反斜杠转正斜杠、剥 ./ 前缀） */
function normalizeRelPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\.\/+/, '').trim();
}

/** 结构化消息中 text parts 的纯文本拼接 */
function flattenStructuredText(payload: AgentAssistantPayload): string {
  const texts: string[] = [];
  for (const part of payload.parts) {
    if (part.type === 'text' && part.text) {
      texts.push(part.text);
    }
  }
  return texts.join('\n');
}

/** 写工具逐 part 的改动统计（与渲染层 fileEdit segment 计数语义一致） */
type WriteToolStat = { add: number; del: number };

/** 按路径聚合的改动累加表 */
type PathStatMap = Map<string, WriteToolStat>;

/** 从写工具参数提取文件路径 */
function writeToolPath(args: Record<string, unknown>): string {
  const raw = firstStringArg(args, FILE_PATH_ARG_KEYS);
  return raw ? normalizeRelPath(raw) : '';
}

/** 结构化消息写工具统计（Edit/str_replace 计新旧文本行数，Write 计新内容行数） */
function collectWriteToolStats(payload: AgentAssistantPayload): PathStatMap {
  const byPath: PathStatMap = new Map();
  for (const part of payload.parts) {
    if (part.type !== 'tool' || !WRITE_TOOLS.has(part.name)) {
      continue;
    }
    const args = part.args ?? {};
    const p = writeToolPath(args);
    if (!p) {
      continue;
    }
    const stat = byPath.get(p) ?? { add: 0, del: 0 };
    if (part.name === 'Edit' || part.name === 'str_replace') {
      stat.add += countLines(firstStringArg(args, NEW_STRING_ARG_KEYS));
      stat.del += countLines(firstStringArg(args, OLD_STRING_ARG_KEYS));
    } else {
      stat.add += countLines(typeof args.content === 'string' ? args.content : '');
    }
    byPath.set(p, stat);
  }
  return byPath;
}

/** 从文本中提取 ```diff 围栏块（不闭合的尾块忽略） */
function extractDiffFences(text: string): string[] {
  const out: string[] = [];
  const re = /```(?:diff|patch)\s*\n([\s\S]*?)```/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const body = (m[1] ?? '').trimEnd();
    if (body) {
      out.push(body);
    }
  }
  return out;
}

/** 末条助手消息的 diff 摘要（写工具优先，纯文本围栏回退） */
function summarizeAssistantDiff(lastAssistantRaw: string): {
  hasAgentDiff: boolean;
  additions: number;
  deletions: number;
  filePaths: string[];
  fileCount: number;
} {
  if (!lastAssistantRaw) {
    return { hasAgentDiff: false, additions: 0, deletions: 0, filePaths: [], fileCount: 0 };
  }

  const byPath: PathStatMap = new Map();
  let chunkCount = 0;
  const structured =
    lastAssistantRaw.length <= STRUCTURED_PARSE_MAX_CHARS
      ? parseAgentAssistantPayload(lastAssistantRaw)
      : null;

  if (structured) {
    const stats = collectWriteToolStats(structured);
    for (const [p, s] of stats) {
      const acc = byPath.get(p) ?? { add: 0, del: 0 };
      acc.add += s.add;
      acc.del += s.del;
      byPath.set(p, acc);
      chunkCount += 1;
    }
  }

  // 写工具无产出的消息（纯文本回复或旧格式）回退围栏扫描：只扫末尾 30KB。
  if (chunkCount === 0) {
    const textForDiff =
      lastAssistantRaw.length > DIFF_SCAN_MAX_CHARS
        ? lastAssistantRaw.slice(-DIFF_SCAN_MAX_CHARS)
        : lastAssistantRaw;
    for (const chunk of extractDiffFences(textForDiff)) {
      const p = extractDiffRelPath(chunk);
      const { add, del } = countDiffLinesInChunk(chunk);
      chunkCount += 1;
      if (p) {
        const acc = byPath.get(p) ?? { add: 0, del: 0 };
        acc.add += add;
        acc.del += del;
        byPath.set(p, acc);
      }
    }
  }

  const filePaths = [...byPath.keys()];
  let additions = 0;
  let deletions = 0;
  for (const s of byPath.values()) {
    additions += s.add;
    deletions += s.del;
  }

  return {
    hasAgentDiff: chunkCount > 0,
    additions,
    deletions,
    filePaths,
    fileCount: Math.max(filePaths.length, chunkCount),
  };
}

/** 剥离 fenced 块后的副标题取样文本 */
function stripFencedBlocks(text: string): string {
  return text.replace(/```[\s\S]*?```/g, ' ').trim();
}

/** 由上下文计算摘要（无缓存参与） */
function computeThreadRowSummary(context: SidebarMessageContext): ThreadRowSummary {
  const last = context.lastVisible;
  const prev = context.previousVisible;
  const isAwaitingReply = last?.role === 'user';

  // 结构化消息先拍平为纯文本（截断放在拍平之后）。
  const structured =
    context.lastAssistantRaw.length <= STRUCTURED_PARSE_MAX_CHARS
      ? parseAgentAssistantPayload(context.lastAssistantRaw)
      : null;
  const lastAssistantText = structured
    ? flattenStructuredText(structured)
    : context.lastAssistantRaw;

  const diff = summarizeAssistantDiff(context.lastAssistantRaw);

  // subtitle 只需开头 2KB。
  const textForSubtitle =
    lastAssistantText.length > SUBTITLE_HEAD_MAX_CHARS
      ? lastAssistantText.slice(0, SUBTITLE_HEAD_MAX_CHARS)
      : lastAssistantText;

  let subtitleFallback = '';
  if (isAwaitingReply && last?.role === 'user') {
    subtitleFallback = firstLine(last.content, 72);
  } else if (context.lastAssistantRaw) {
    subtitleFallback = firstLine(stripFencedBlocks(textForSubtitle), 72);
  }
  if (!subtitleFallback && last?.role === 'user') {
    subtitleFallback = firstLine(last.content, 72);
  }
  if (!subtitleFallback && prev?.role === 'user') {
    subtitleFallback = firstLine(prev.content, 72);
  }

  return {
    previewCount: context.previewCount,
    hasUserMessages: context.hasUserMessages,
    isAwaitingReply,
    hasAgentDiff: diff.hasAgentDiff,
    additions: diff.additions,
    deletions: diff.deletions,
    filePaths: diff.filePaths,
    fileCount: diff.fileCount,
    subtitleFallback,
  };
}

/**
 * 带缓存的线程侧栏摘要：签名命中直接复用，未命中重算并回填。
 * @param thread 线程（id + messages）
 */
export function summarizeThreadForSidebarWithMeta(thread: {
  id: string;
  messages: SummaryInputMessage[];
}): SummaryResult {
  const context = collectSidebarMessageContext(thread.messages);
  const signature = buildSummarySignature(context);
  const cached = summaryCache.get(thread.id);
  if (cached && cached.signature === signature) {
    cached.accessedAt = ++summaryCacheAccessClock;
    return { summary: cached.summary, cacheHit: true };
  }

  const summary = computeThreadRowSummary(context);
  summaryCache.set(thread.id, {
    threadId: thread.id,
    signature,
    summary,
    accessedAt: ++summaryCacheAccessClock,
  });
  enforceSummaryCacheLimit();
  return { summary, cacheHit: false };
}

/** 缓存便捷封装（不关心 cacheHit 时使用） */
export function summarizeThreadForSidebar(thread: {
  id: string;
  messages: SummaryInputMessage[];
}): ThreadRowSummary {
  return summarizeThreadForSidebarWithMeta(thread).summary;
}

/** 清理已不存在线程的缓存条目（删除线程后防泄漏） */
export function pruneSummaryCache(activeIds: ReadonlySet<string>): void {
  for (const [key, entry] of summaryCache) {
    if (!activeIds.has(entry.threadId)) {
      summaryCache.delete(key);
    }
  }
}

/** 测试辅助：清空缓存与时钟 */
export function clearSummaryCacheForTests(): void {
  summaryCache.clear();
  summaryCacheAccessClock = 0;
}

/** 时间戳是否落在本地今天（侧栏「今日/归档」分组依据） */
export function isTimestampToday(ts: number, now = Date.now()): boolean {
  const d = new Date(ts);
  const n = new Date(now);
  return (
    d.getFullYear() === n.getFullYear() &&
    d.getMonth() === n.getMonth() &&
    d.getDate() === n.getDate()
  );
}
