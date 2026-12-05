/**
 * 侧路轮历史隔离
 *
 * 侧路轮（aside / btw turn）指不进入主对话历史的旁路问答：
 * 其输入与产出**不得污染主轮历史**，最多以「一次性上下文」形式注入。
 */

/** 侧路轮条目 */
export interface SideTurnEntry {
  /** 所属线程 */
  threadId: string;
  /** 侧路轮 id */
  turnId: string;
  /** 角色 */
  role: 'user' | 'assistant';
  /** 正文 */
  content: string;
  /** 创建时间 */
  createdAt: number;
}

/** 侧路轮历史存储（按线程隔离） */
export interface SideTurnStore {
  /** 追加一条侧路轮条目 */
  append(entry: SideTurnEntry): void;
  /** 读取某线程的侧路轮历史（按时间正序） */
  read(threadId: string): SideTurnEntry[];
  /** 生成一次性注入文本（不含主历史） */
  buildInjection(threadId: string, turnId: string, maxChars?: number): string;
  /** 清空某线程的侧路轮历史 */
  clear(threadId: string): void;
}

/** 默认注入文本上限（字符） */
const DEFAULT_INJECTION_MAX_CHARS = 8000;

/** 侧路轮无工具提醒：工具不可用，仅纯文本作答 */
export const SIDE_CHANNEL_NO_TOOLS_REMINDER = [
  '<system-reminder>',
  'Ephemeral side-channel turn; reuses current conversation context.',
  'Tool catalog may be attached only to keep the prompt cache warm; tools are NOT available this turn.',
  'Do NOT emit tool calls; reply plain text only. Any tool calls are discarded without execution.',
  '</system-reminder>',
].join('\n');

/**
 * 创建侧路轮历史存储
 *
 * @returns 隔离的侧路轮存储（进程内存态）
 */
export function createSideTurnStore(): SideTurnStore {
  const byThread = new Map<string, SideTurnEntry[]>();

  /** 读取线程桶（不存在时创建） */
  const bucketOf = (threadId: string): SideTurnEntry[] => {
    const existing = byThread.get(threadId);
    if (existing) {
      return existing;
    }
    const created: SideTurnEntry[] = [];
    byThread.set(threadId, created);
    return created;
  };

  return {
    /** 追加一条侧路轮条目 */
    append(entry: SideTurnEntry): void {
      bucketOf(entry.threadId).push(entry);
    },
    /** 读取某线程的侧路轮历史 */
    read(threadId: string): SideTurnEntry[] {
      return [...(byThread.get(threadId) ?? [])].sort((left, right) => left.createdAt - right.createdAt);
    },
    /**
     * 生成一次性注入文本
     *
     * 只拼接指定侧路轮的问答对，超出上限时保留尾部（最新内容优先）。
     */
    buildInjection(threadId: string, turnId: string, maxChars = DEFAULT_INJECTION_MAX_CHARS): string {
      const entries = (byThread.get(threadId) ?? []).filter((entry) => entry.turnId === turnId);
      const joined = entries.map((entry) => `${entry.role}: ${entry.content}`).join('\n');
      if (joined.length <= maxChars) {
        return joined;
      }
      return joined.slice(joined.length - maxChars);
    },
    /** 清空某线程的侧路轮历史 */
    clear(threadId: string): void {
      byThread.delete(threadId);
    },
  };
}

/**
 * 判定条目是否属于主历史
 *
 * 侧路轮条目恒不进入主历史：主历史只接受 `turnId` 缺省的常规条目。
 *
 * @param entry 侧路轮条目
 * @param mainTurnId 主轮 id（缺省视为无）
 * @returns 是否属于主历史
 */
export function isMainHistoryEntry(entry: SideTurnEntry, mainTurnId?: string): boolean {
  if (!mainTurnId) {
    return false;
  }
  return entry.turnId === mainTurnId;
}

/**
 * 构造侧路轮模型消息（仅侧路历史 + 当前问题，不含主历史）
 *
 * @param entries 该线程既有侧路轮条目
 * @param question 当前问题
 * @returns 角色消息数组
 */
export function buildSideTurnMessages(
  entries: readonly SideTurnEntry[],
  question: string,
): Array<{ role: 'user' | 'assistant'; content: string }> {
  const history = [...entries]
    .sort((left, right) => left.createdAt - right.createdAt)
    .map((entry) => ({ role: entry.role, content: entry.content }));
  return [...history, { role: 'user' as const, content: question }];
}
