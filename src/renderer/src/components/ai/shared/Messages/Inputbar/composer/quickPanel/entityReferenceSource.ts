// info 实体引用 suggestion 源 — 通过 @ 触发，引用对话历史
// info 参考 useEntityReferenceMentionSource 设计
// info 支持：查询最近对话、异步加载 transcript、自引用排除、重复插入防护、空状态展示
import type { Editor } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
// info 主题化反馈实例（message 跟随局部主题）
import { getAiSharedStatic } from '../../../../providers/useAiSharedStatic';
import type { QuickPanelItem } from '../quickPanel/suggestionItem';
import { NodeIPCServerUrl } from '../../../../../../../consts/request';
import { axiosInstance } from '../../../../../../../../setupAxios';
import { fetchTranscript } from './fetchTranscript';

// info P0: 使用 COMPOSER_INPUT_MAX_LENGTH 常量（替代硬编码 100000）
const COMPOSER_INPUT_MAX_LENGTH = 100000;

// info 引用结果上限
const REFERENCE_RESULT_LIMIT = 50;
// info 列表拉取上限
const REFERENCE_LIST_FETCH_LIMIT = 200;
// info 输入框剩余字符数低于此值时不插入引用
const REFERENCE_MIN_ROOM_CHARS = 1000;
// info 缓存 TTL
const CACHE_TTL = 30000;

// info 会话信息接口
interface SessionInfo {
  id: string;
  title: string;
  lastActiveAt: number;
  messageCount: number;
}

// info 按 featureType 隔离的会话列表缓存（防止跨 Feature 数据泄漏）
interface SessionCacheEntry {
  sessions: SessionInfo[];
  cacheTime: number;
}

// info 缓存 Map：key = featureType
const sessionCacheMap = new Map<string, SessionCacheEntry>();

// info 引用 token ID 生成
function referenceTokenId(sessionId: string): string {
  return `reference:${sessionId}`;
}

// info 获取会话列表（带缓存，按 featureType 隔离）
async function fetchSessions(featureType: string): Promise<SessionInfo[]> {
  const now = Date.now();
  const cached = sessionCacheMap.get(featureType);
  if (cached && cached.sessions.length > 0 && now - cached.cacheTime < CACHE_TTL) {
    return cached.sessions;
  }

  try {
    const response = await axiosInstance.post<{
      data: { sessions: SessionInfo[] };
    }>(NodeIPCServerUrl.AISessionsList, { featureType });

    const sessions = response.data?.data?.sessions || [];
    // info 按最后活跃时间降序排列
    sessions.sort((a, b) => (b.lastActiveAt || 0) - (a.lastActiveAt || 0));
    const limited = sessions.slice(0, REFERENCE_LIST_FETCH_LIMIT);
    sessionCacheMap.set(featureType, { sessions: limited, cacheTime: now });
    return limited;
  } catch {
    // info 失败时返回该 featureType 的旧缓存
    return cached?.sessions ?? [];
  }
}

// info 清除缓存（全部或指定 featureType）
export function clearEntityReferenceCache(featureType?: string): void {
  if (featureType) {
    sessionCacheMap.delete(featureType);
  } else {
    sessionCacheMap.clear();
  }
}

// info 获取已插入编辑器的 token ID 集合（用于防重复插入）
function getInsertedTokenIds(editor: Editor): Set<string> {
  const ids = new Set<string>();
  editor.state.doc.descendants((node) => {
    if (node.type.name === 'composerToken') {
      const attrs = node.attrs as { id?: string };
      if (attrs.id) ids.add(attrs.id);
    }
  });
  return ids;
}

// info 获取编辑器当前文本长度（用于输入长度预算检查）
function getEditorTextLength(editor: Editor): number {
  return editor.state.doc.textContent.length;
}

// info 空状态面板项
function createEmptyStateItem(_featureType: string): QuickPanelItem {
  const label = '未找到相关对话';
  return {
    id: 'entity-reference:no-results',
    kind: 'reference' as const,
    label,
    description: '尝试输入其他关键词搜索',
    icon: '\u{1F517}',
    disabled: true,
    promptText: '',
  };
}

// info 根据查询过滤实体引用列表
export async function getEntityReferenceItems(
  query: string,
  featureType: string,
  excludeId?: string,
): Promise<QuickPanelItem[]> {
  const sessions = await fetchSessions(featureType);
  const lowerQuery = query.toLowerCase().trim();

  // info 过滤排除自身
  const filtered = sessions.filter((s) => s.id !== excludeId);

  if (!lowerQuery) {
    // info 空查询：返回最近对话
    const items = filtered.slice(0, REFERENCE_RESULT_LIMIT).map((s) => ({
      id: `ref-${s.id}`,
      kind: 'reference' as const,
      label: s.title || '未命名对话',
      description: `${s.messageCount || 0} 条消息`,
      icon: '\u{1F517}',
      promptText: '',
      payload: {
        conversationId: s.id,
        title: s.title,
      },
    }));

    // info 空状态
    if (items.length === 0) {
      return [createEmptyStateItem(featureType)];
    }
    return items;
  }

  // info 搜索过滤
  const matched = filtered
    .filter(
      (s) =>
        (s.title || '').toLowerCase().includes(lowerQuery),
    )
    .slice(0, REFERENCE_RESULT_LIMIT)
    .map((s) => ({
      id: `ref-${s.id}`,
      kind: 'reference' as const,
      label: s.title || '未命名对话',
      description: `${s.messageCount || 0} 条消息`,
      icon: '\u{1F517}',
      promptText: '',
      payload: {
        conversationId: s.id,
        title: s.title,
      },
    }));

  if (matched.length === 0) {
    return [createEmptyStateItem(featureType)];
  }
  return matched;
}

// info 待处理引用计数（用于阻塞发送）
let pendingReferenceCount = 0;
const pendingReferenceListeners = new Set<() => void>();

// info 获取是否有待处理的引用加载
export function hasPendingReference(): boolean {
  return pendingReferenceCount > 0;
}

// info 注册待处理引用变更监听器
export function onPendingReferenceChange(listener: () => void): () => void {
  pendingReferenceListeners.add(listener);
  return () => {
    pendingReferenceListeners.delete(listener);
  };
}

// info 通知监听器
function notifyPendingReferenceChange(): void {
  pendingReferenceListeners.forEach((fn) => fn());
}

// info 在编辑器中查找并更新引用 token（异步 transcript 加载完成后回填）
// info 若 token 已不存在（已发送/已删除），则静默跳过
function settlePendingReferenceToken(
  editor: Editor,
  tokenId: string,
  promptText: string | null,
): void {
  if (editor.isDestroyed) return;

  const matches: Array<{ position: number; node: ProseMirrorNode }> = [];
  editor.state.doc.descendants((node, position) => {
    if (node.type.name === 'composerToken' && (node.attrs as { id?: string }).id === tokenId) {
      matches.push({ position, node });
    }
  });

  const match = matches[0];
  if (!match) return;

  const transaction = editor.state.tr;
  if (promptText === null) {
    // info 加载失败：删除 token
    transaction.delete(match.position, match.position + match.node.nodeSize);
  } else {
    // info 加载成功：更新 promptText 和 label
    transaction.setNodeMarkup(match.position, undefined, {
      ...match.node.attrs,
      promptText,
    });
  }
  editor.view.dispatch(transaction);
}

// info 插入实体引用 token 并异步加载 transcript
// info 返回 token ID 用于后续 settlement
export function insertEntityReference(
  editor: Editor,
  sessionId: string,
  title: string,
  featureType: string,
): void {
  const tokenId = referenceTokenId(sessionId);
  const insertedIds = getInsertedTokenIds(editor);

  // info 防重复插入
  if (insertedIds.has(tokenId)) return;

  // info 输入长度预算检查
  const remainingChars = COMPOSER_INPUT_MAX_LENGTH - getEditorTextLength(editor);
  if (remainingChars < REFERENCE_MIN_ROOM_CHARS) {
    void getAiSharedStatic().message.warning('输入内容过长，无法插入引用对话');
    return;
  }

  // info 同步插入 token（先占位，transcript 异步加载后回填）
  editor
    .chain()
    .focus()
    .insertContent([
      {
        type: 'composerToken',
        attrs: {
          id: tokenId,
          kind: 'reference',
          label: title || '未命名对话',
          icon: '\u{1F517}',
          promptText: '',
          payload: {
            conversationId: sessionId,
            title,
          },
        },
      },
      { type: 'text', text: ' ' },
    ])
    .run();

  // info 开始异步加载 transcript
  pendingReferenceCount += 1;
  notifyPendingReferenceChange();

  void (async () => {
    try {
      const transcript = await fetchTranscript(sessionId, featureType);
      if (transcript) {
        // info 格式化对话上下文为 XML 块注入 promptText
        const promptText = formatEntityReferencePromptText(
          title || '未命名对话',
          transcript.preview,
          transcript.messageCount,
        );
        settlePendingReferenceToken(editor, tokenId, promptText);
      } else {
        settlePendingReferenceToken(editor, tokenId, null);
        void getAiSharedStatic().message.error('加载引用对话失败');
      }
    } catch {
      settlePendingReferenceToken(editor, tokenId, null);
      void getAiSharedStatic().message.error('加载引用对话失败');
    } finally {
      pendingReferenceCount -= 1;
      notifyPendingReferenceChange();
    }
  })();
}

// info 格式化引用对话上下文为 XML 块（注入用户消息，告知 AI 模型引用的对话内容）
// info 参考 buildEntityReferencePromptText 设计
function formatEntityReferencePromptText(
  title: string,
  preview: string,
  messageCount: number,
): string {
  const safeTitle = title.replace(/"/g, "'");
  const body = preview || '[empty]';
  const note = messageCount > 0
    ? `\n[showing recent messages from ${messageCount} total]\n`
    : '\n';

  return `<referenced-conversation type="topic" name="${safeTitle}">${note}${body}\n</referenced-conversation>`;
}