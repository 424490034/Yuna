/**
 * turnContextCore — 轮次上下文注入纯核心
 * 背景：git 快照 / 相关性记忆召回等每轮易变内容原先注入 system 追加块，导致
 * provider 前缀缓存（DeepSeek 自动前缀缓存 / Anthropic cache_control）逐轮失效，
 * 对话历史全量重算造成首字延迟随历史增长。本核心提供：
 * 1. 轮次上下文块拼接（固定标题，空块过滤）
 * 2. 上下文注入到最后一条 user 消息（纯函数，仅影响发往模型的副本）
 * 3. 线程级快照缓存（工作区树/记忆索引按线程首次计算后复用，跨轮字节稳定）
 */

/** 轮次上下文段落固定标题 */
const TURN_CONTEXT_HEADER = '【本轮上下文快照】';

/** 轮次上下文段落说明（置于标题下方，声明时效性防模型误解为历史消息） */
const TURN_CONTEXT_NOTE = '（以下为本轮实时上下文快照，仅供本轮参考，不属于用户发言内容）';

/**
 * 拼接轮次上下文段落（固定标题 + 块间空行分隔）
 * @param blocks 上下文块列表（git 快照 / 相关性记忆等）
 * @returns 拼接后的段落文本；无有效块时返回 null
 */
export function buildTurnContextSection(blocks: string[]): string | null {
  const parts = blocks.map((b) => b.trim()).filter((b) => b.length > 0);
  if (parts.length === 0) {
    return null;
  }
  return [TURN_CONTEXT_HEADER, TURN_CONTEXT_NOTE, ...parts].join('\n\n');
}

/**
 * 将轮次上下文段落追加到最后一条 user 消息尾部（纯函数，不改原数组）
 * 注入位置与 @ 引用展开同模式：最后一条 user 消息（历史中末位 user，非数组末位），
 * 保证该消息之前的前缀跨轮字节稳定，provider 前缀缓存可命中整段历史
 * @param messages 消息列表（浅拷贝后修改，原对象不动）
 * @param section 上下文段落（空串/空白时原样返回）
 */
export function appendTurnContextToLastUser<
  T extends { role: string; content: string },
>(messages: T[], section: string): T[] {
  const trimmed = section.trim();
  if (trimmed.length === 0) {
    return messages;
  }
  let targetIndex = -1;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i].role === 'user') {
      targetIndex = i;
      break;
    }
  }
  if (targetIndex < 0) {
    return messages;
  }
  return messages.map((m, i) =>
    i === targetIndex
      ? { ...m, content: `${m.content}\n\n---\n\n${trimmed}` }
      : m,
  );
}

/**
 * 创建线程级快照缓存（同 key 首次计算后复用，跨轮字节稳定）
 * 用于工作区树摘要 / 记忆索引等「内容会漂移但无需实时」的注入源：
 * 快照一次后同一会话所有轮次复用同一字符串，保住前缀缓存头部
 * @param maxEntries 容量上限（FIFO 淘汰最早条目，防线程泄漏增长）
 */
export function createThreadScopedSnapshotCache<T>(maxEntries = 200): {
  get: (key: string, compute: () => Promise<T>) => Promise<T>;
  clear: () => void;
} {
  const store = new Map<string, T>();
  return {
    /** 读取快照（未命中时计算并写入；命中时直接复用） */
    async get(key: string, compute: () => Promise<T>): Promise<T> {
      const cached = store.get(key);
      if (cached !== undefined) {
        return cached;
      }
      const value = await compute();
      store.set(key, value);
      // info 超容量 FIFO 淘汰：删除 Map 中最早写入的条目（Map 迭代序即插入序）
      while (store.size > maxEntries) {
        const oldest = store.keys().next();
        if (oldest.done) {
          break;
        }
        store.delete(oldest.value);
      }
      return value;
    },
    /** 全量清空（注入源变更时调用：下一轮重建快照，保前缀缓存语义正确） */
    clear(): void {
      store.clear();
    },
  };
}
