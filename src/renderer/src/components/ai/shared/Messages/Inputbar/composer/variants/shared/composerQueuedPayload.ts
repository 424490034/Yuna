// info Composer 排队消息载荷构建器
// info 将序列化的 Composer 草稿转换为排队消息载荷
// info 参考 composerQueuedPayload.ts 设计

import type { ComposerSerializedDraft, ComposerSerializedToken } from '../../types';
import type { FileUIPart, SendMessagePayload } from '../../../types';
import { getComposerTokenIds } from './composerTokens';

// info 构建选项
export interface BuildComposerQueuedPayloadOptions {
  // info 当前 Composer 持有的文件列表
  files: FileUIPart[];
  // info 文件到 Token ID 的映射函数
  fileTokenId: (file: FileUIPart) => string;
  // info 是否要求文本内容
  requireText?: boolean;
  // info 变体特定的额外载荷字段
  extra?: (tokenIds: Set<string>, attachedFiles: FileUIPart[]) => Partial<SendMessagePayload>;
}

// info 检查是否有未同步的附件
export function hasUnsyncedComposerAttachments(files: FileUIPart[], attachedFiles: FileUIPart[]): boolean {
  return attachedFiles.length !== files.length;
}

// info 从序列化 token 中提取 $ workspace 的项目路径(cwd)
// info 找到 kind='workspace' 的 token,读取 payload.projectLocalPath 作为参考项目路径
// info 用于规范 Claude SDK 等运行时的执行范围;仅取第一个(设计上 $ 只能选一个)
export function extractWorkspaceCwd(
  tokens: readonly ComposerSerializedToken[],
): string | undefined {
  for (const token of tokens) {
    if (token.kind !== 'workspace') continue;
    const payload = token.payload as { projectLocalPath?: string } | undefined;
    const projectPath = payload?.projectLocalPath;
    if (projectPath) return projectPath;
  }
  return undefined;
}

// info 将序列化草稿转换为排队消息载荷
// info 修剪边界空白行，按 Token ID 过滤附件，构建文本部分
export function buildComposerQueuedPayload(
  draft: ComposerSerializedDraft,
  { files, fileTokenId, requireText = false, extra }: BuildComposerQueuedPayloadOptions,
): SendMessagePayload | null {
  const hasText = draft.text.trim().length > 0;
  const text = hasText ? draft.text : '';
  const tokenIds = getComposerTokenIds(draft.tokens);
  const attachedFiles = files.filter((file) => tokenIds.has(fileTokenId(file)));
  if (hasUnsyncedComposerAttachments(files, attachedFiles)) return null;
  if (requireText ? !hasText : !hasText && attachedFiles.length === 0) return null;

  // info 提取 $ workspace 项目路径作为 cwd(参考项目路径,限制运行时执行范围)
  const workspaceCwd = extractWorkspaceCwd(draft.tokens);

  return {
    text,
    files: attachedFiles.length ? attachedFiles : undefined,
    tokens: draft.tokens,
    ...(workspaceCwd ? { cwd: workspaceCwd } : {}),
    ...extra?.(tokenIds, attachedFiles),
  };
}

// info 获取 Composer 历史文本
// info 提取消息 part 中的文本内容
export function getComposerHistoryText(userMessageParts: unknown[]): string {
  if (!userMessageParts || userMessageParts.length === 0) return '';

  return userMessageParts
    .map((part) => {
      if (typeof part === 'string') return part;
      if (part && typeof part === 'object') {
        const obj = part as Record<string, unknown>;
        if (typeof obj.text === 'string') return obj.text;
        if (typeof obj.content === 'string') return obj.content;
      }
      return '';
    })
    .filter(Boolean)
    .join('\n');
}