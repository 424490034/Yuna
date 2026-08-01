// info Composer 排队消息载荷构建器
// info 将序列化的 Composer 草稿转换为排队消息载荷
// info 基于 Cherry Studio composerQueuedPayload.ts 设计迁移

// info Composer 附件接口
// info TODO: 从 @/renderer/utils/message/composerAttachment 导入真实的 ComposerAttachment 类型
interface ComposerAttachment {
  id: string;
  name: string;
  size: number;
  type: string;
}

// info Composer 序列化草稿
// info TODO: 从 ../../tokens 导入真实的 ComposerSerializedDraft 类型
interface ComposerSerializedDraft {
  text: string;
  tokens: ComposerSerializedToken[];
}

// info Composer 序列化 Token
interface ComposerSerializedToken {
  id: string;
  kind: string;
  label: string;
  promptText?: string;
  payload?: unknown;
}

// info 推理强度选项类型
type ReasoningEffortOption = 'default' | 'none' | 'auto' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';

// info 排队消息载荷
// info TODO: 从 @/shared/ai/transport 导入真实的 ComposerQueuedMessagePayload 类型
interface ComposerQueuedMessagePayload {
  text: string;
  attachments?: Array<Record<string, unknown>>;
  userMessageParts?: unknown[];
  mentionedModels?: string[];
  reasoningEffort?: ReasoningEffortOption;
  fastMode?: boolean;
}

// info 获取 Token ID 集合
function getComposerTokenIds(tokens: readonly ComposerSerializedToken[], kind?: string): Set<string> {
  return new Set(tokens.filter((token) => !kind || token.kind === kind).map((token) => token.id));
}

// info 去除草稿边界空白行
// info TODO: 从 ../../composerDraft 导入真实的 trimComposerDraftBoundaryBlankLines
function trimComposerDraftBoundaryBlankLines(draft: ComposerSerializedDraft): ComposerSerializedDraft {
  return { ...draft, text: draft.text.trim() };
}

// info 创建 Composer 用户消息部分
// info TODO: 从 ../../composerDraft 导入真实的 createComposerUserMessageParts
function createComposerUserMessageParts(_draft: ComposerSerializedDraft): unknown[] {
  return [];
}

// info 构建选项
export interface BuildComposerQueuedPayloadOptions {
  // info 当前 Composer 持有的文件列表
  files: ComposerAttachment[];
  // info 文件到 Token ID 的映射函数
  fileTokenId: (file: ComposerAttachment) => string;
  // info 是否要求文本内容
  requireText?: boolean;
  // info 变体特定的额外载荷字段
  extra?: (tokenIds: Set<string>, attachedFiles: ComposerAttachment[]) => Partial<ComposerQueuedMessagePayload>;
}

// info 检查是否有未同步的附件
export function hasUnsyncedComposerAttachments(files: ComposerAttachment[], attachedFiles: ComposerAttachment[]): boolean {
  return attachedFiles.length !== files.length;
}

// info 将序列化草稿转换为排队消息载荷
// info 修剪边界空白行，按 Token ID 过滤附件，构建文本部分
export function buildComposerQueuedPayload(
  draft: ComposerSerializedDraft,
  { files, fileTokenId, requireText = false, extra }: BuildComposerQueuedPayloadOptions,
): ComposerQueuedMessagePayload | null {
  const normalizedDraft = trimComposerDraftBoundaryBlankLines(draft);
  const hasText = normalizedDraft.text.trim().length > 0;
  const text = hasText ? normalizedDraft.text : '';
  const tokenIds = getComposerTokenIds(normalizedDraft.tokens);
  const attachedFiles = files.filter((file) => tokenIds.has(fileTokenId(file)));
  if (hasUnsyncedComposerAttachments(files, attachedFiles)) return null;
  if (requireText ? !hasText : !hasText && attachedFiles.length === 0) return null;

  const userMessageParts = createComposerUserMessageParts(normalizedDraft);

  return {
    text,
    attachments: attachedFiles.length ? (attachedFiles as unknown as Array<Record<string, unknown>>) : undefined,
    userMessageParts,
    ...extra?.(tokenIds, attachedFiles),
  };
}

// info 获取 Composer 历史文本
// info 知识库 Token 的 promptText 不回写历史（避免虚假声明）
// info TODO: 从 @/renderer/utils/message/composerTokens 导入真实的 getComposerTextFromParts
export function getComposerHistoryText(_userMessageParts: unknown[]): string {
  // info TODO: 实现真实的文本提取逻辑
  return '';
}