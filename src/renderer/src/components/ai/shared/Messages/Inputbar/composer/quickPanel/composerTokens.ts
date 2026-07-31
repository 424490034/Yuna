// info 编辑器 Token 工具函数 — token ID 生成、知识库 token 与附件 token 转换
// info 基于 Cherry Studio composerTokens.ts 设计迁移
import type { ComposerTokenAttrs } from '../types';

// info 知识库信息接口
export interface KnowledgeBaseInfo {
  id: number;
  name: string;
}

// info 知识库 token ID 生成
export function composerKnowledgeBaseTokenId(base: KnowledgeBaseInfo): string {
  return `knowledge:${base.id}`;
}

// info 将知识库转换为 ComposerToken 属性
// info 关键：promptText 告知 AI 模型用户已附加知识库，包含 id 和名称
// info 基于 Cherry Studio knowledgeBaseToComposerToken 设计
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

// info 从 token 列表中获取指定类型的 token ID 集合
export function getComposerTokenIds(
  tokens: readonly ComposerTokenAttrs[],
  kind?: ComposerTokenAttrs['kind'],
): Set<string> {
  return new Set(
    tokens
      .filter((token) => !kind || token.kind === kind)
      .map((token) => token.id),
  );
}

// info 检查 token 列表中是否存在指定 ID 的 token
export function hasComposerToken(
  tokens: readonly ComposerTokenAttrs[],
  id: string,
): boolean {
  return tokens.some((token) => token.id === id);
}