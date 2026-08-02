// info 编辑器 Token 工具函数 — 知识库 token ID 生成与转换
// info 参考 composerTokens.ts 设计
import type { ComposerTokenAttrs } from '../types';

// info 知识库信息接口
export interface KnowledgeBaseInfo {
  id: number;
  name: string;
}

// info 知识库 token ID 生成
function composerKnowledgeBaseTokenId(base: KnowledgeBaseInfo): string {
  return `knowledge:${base.id}`;
}

// info 将知识库转换为 ComposerToken 属性
// info 关键：promptText 告知 AI 模型用户已附加知识库，包含 id 和名称
// info 参考 knowledgeBaseToComposerToken 设计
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
