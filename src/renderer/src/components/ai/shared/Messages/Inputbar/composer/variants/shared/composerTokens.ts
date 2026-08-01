// info Composer Token 工具函数
// info 提供文件/知识库 Token ID 生成、Token 类型过滤和转换
// info 基于 Cherry Studio composerTokens.ts 设计迁移

import type { ComposerSerializedToken, ComposerTokenAttrs } from '../../types';

// info 附件信息接口
export interface ComposerAttachmentInfo {
  id: string;
  name: string;
  size: number;
  type: string;
}

// info 知识库信息接口
export interface KnowledgeBaseInfo {
  id: string;
  name: string;
}

// info Composer 草稿 Token 接口
export interface ComposerDraftToken {
  id: string;
  kind: string;
  label: string;
  icon?: string;
  description?: string;
  promptText?: string;
  payload?: unknown;
}

// info 生成文件 Token ID
export const composerFileTokenId = (file: { id: string }): string => `file:${file.id}`;

// info 生成知识库 Token ID
export const composerKnowledgeBaseTokenId = (base: { id: string }): string => `knowledge:${base.id}`;

// info 将附件转换为 Composer Token
export function fileToComposerToken(file: ComposerAttachmentInfo): ComposerTokenAttrs {
  return {
    id: composerFileTokenId(file),
    kind: 'file',
    label: file.name,
    promptText: '',
    payload: {
      name: file.name,
      size: file.size,
      type: file.type,
    },
  };
}

// info 将知识库转换为 Composer Token
// info 关键：promptText 告知 AI 模型用户已附加知识库，包含 id 和名称
// info 每个知识库贡献独立的句子，告知模型使用 kb_* 工具
export function knowledgeBaseToComposerToken(base: KnowledgeBaseInfo): ComposerTokenAttrs {
  return {
    id: composerKnowledgeBaseTokenId(base),
    kind: 'knowledge',
    label: base.name,
    promptText: `The user attached knowledge base "${base.name}" (id: ${base.id}) — use that id with the kb_* tools.`,
    payload: {
      knowledgeBaseId: base.id,
    },
  };
}

// info 获取指定类型的 Token ID 集合
// info kind 参数可选：不传则返回所有 Token 的 ID
export const getComposerTokenIds = (
  tokens: readonly ComposerSerializedToken[],
  kind?: string,
): Set<string> => {
  const ids = new Set<string>();
  for (const token of tokens) {
    if (!kind || token.kind === kind) {
      ids.add(token.id);
    }
  }
  return ids;
};

// info 检查 Token 列表中是否存在指定 ID 的 Token
export function hasComposerToken(
  tokens: readonly ComposerSerializedToken[],
  id: string,
): boolean {
  return tokens.some((token) => token.id === id);
}