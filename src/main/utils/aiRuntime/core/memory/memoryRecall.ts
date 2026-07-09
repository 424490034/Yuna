// info 自动召回逻辑 — 三层记忆注入（参考 openclaw 记忆机制）
// info 第一层：MEMORY.md（长期记忆，每次对话注入）
// info 第二层：今日笔记摘要（today notes，每次对话注入，类似 openclaw daily memory）
// info 第三层：关键词匹配召回相关笔记（按用户消息搜索，FTS5 + BM25）
// info 失败不阻断主 chat（返回空串）

import { MemoryService } from './MemoryService';
import { RECALL_DEFAULTS, type MemoryNamespace } from './types';
import { aiLogger } from '../../../logger';

// info 自动召回并构建 system prompt 拼接片段
// info featureType: 当前 feature（terminal/desktop/edge/wallpaper）
// info userMessage: 最新用户消息，作为召回 query
// info 返回空串表示无记忆或禁用，调用方原样拼接
export async function recallAndBuildFragment(
  userMessage: string,
  featureType: string,
): Promise<string> {
  try {
    // info 第一层：读取 MEMORY.md（长期记忆，每次对话都注入）
    const longTermMemory = MemoryService.readLongTermMemory();

    // info 第二层：今日笔记摘要（今天保存的记忆条目，每次对话注入）
    const todayNotes = MemoryService.readTodayNotesSummary();

    // info 第三层：关键词匹配召回相关笔记（按用户消息搜索）
    let searchFragment = '';
    if (userMessage && userMessage.trim().length >= 2) {
      const featureNs = normalizeFeatureNamespace(featureType);
      const namespaces: MemoryNamespace[] = featureNs
        ? ['global', featureNs]
        : ['global'];

      const hits = await MemoryService.search(
        userMessage,
        namespaces,
        RECALL_DEFAULTS.topK,
      );

      if (hits.length > 0) {
        const lines = hits.map(
          (h) =>
            `- [${h.type}/${h.namespace}] ${h.name}: ${h.description}`,
        );
        searchFragment = `\n\n## 相关记忆笔记（按需参考）\n${lines.join('\n')}`;
      }
    }

    // info 拼接三层记忆
    const memoryMdFragment = longTermMemory
      ? `\n\n## 长期记忆\n${longTermMemory}`
      : '';

    const todayNotesFragment = todayNotes
      ? `\n\n## 今日记忆笔记\n${todayNotes}`
      : '';

    return `${memoryMdFragment}${todayNotesFragment}${searchFragment}`;
  } catch (err) {
    // info 召回失败绝不阻断主 chat
    aiLogger.warn(
      `[memoryRecall] 召回失败，跳过: ${err instanceof Error ? err.message : String(err)}`,
    );
    return '';
  }
}

// info featureType → MemoryNamespace 归一化（非法值返回 null，仅召回 global）
function normalizeFeatureNamespace(
  featureType: string,
): MemoryNamespace | null {
  const map: Record<string, MemoryNamespace> = {
    terminal: 'terminal',
    desktop: 'desktop',
    edge: 'edge',
    wallpaper: 'wallpaper',
  };
  return map[featureType] ?? null;
}
