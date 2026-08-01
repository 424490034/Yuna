// info Chat Composer Token 工具函数
// info 聊天场景专用的 Composer Token ID 生成和类型导出
// info 基于 Cherry Studio chatComposerTokens.ts 设计迁移

import type { ComposerDraftToken, ComposerSerializedToken, ComposerTokenKind } from '../types';
import { normalizeComposerTokenAttrs } from '../types';

import {
  composerFileTokenId,
  composerKnowledgeBaseTokenId,
} from './shared/composerTokens';

// info 重新导出共享 Token 工具函数
export {
  fileToComposerToken,
  getComposerTokenIds,
  hasComposerToken,
  knowledgeBaseToComposerToken,
} from './shared/composerTokens';

// info 重新导出类型和工具函数（供外部使用）
export type { ComposerDraftToken, ComposerSerializedToken, ComposerTokenKind };
export { normalizeComposerTokenAttrs };

// info 聊天场景 Token ID 生成器
// info 提供 file() 和 knowledge() 两个方法，分别生成文件/知识库 Token ID
export const chatComposerTokenId = {
  // info 生成文件 Token ID
  file: composerFileTokenId,
  // info 生成知识库 Token ID
  knowledge: composerKnowledgeBaseTokenId,
};