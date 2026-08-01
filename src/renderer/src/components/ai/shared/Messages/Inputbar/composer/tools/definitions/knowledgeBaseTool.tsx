// info 知识库工具定义
// info 允许用户选择知识库为消息提供上下文，支持知识库 Token 编辑器与状态同步

import { defineTool, type ToolRenderContext } from '../../toolRuntime/types';
import { KNOWLEDGE_BASE_TOOLBAR_MANIFEST } from '../../toolRuntime/toolbarManifests';
import { composerKnowledgeBaseTokenId, getComposerTokenIds } from '../../variants/shared/composerTokens';

// info 知识库运行时上下文类型
type KnowledgeBaseToolContext = ToolRenderContext<
  readonly ['selectedKnowledgeBases', 'files', 'selectableKnowledgeBases'],
  readonly ['setSelectedKnowledgeBases']
>;

// info 知识库运行时组件
// info TODO: 接入真实的 KnowledgeBaseButton 组件（../../components/KnowledgeBaseButton）
const KnowledgeBaseToolRuntime = ({ context: _context }: { context: KnowledgeBaseToolContext }) => {

  // info TODO: 实现知识库选择器注册逻辑
  // info 当前为占位实现，后续需连接到知识库选择器 UI
  // info 需要处理 disabled 状态：当文件存在时禁用，或当模型不支持 tool_use 时禁用

  return null;
};

// info 知识库工具定义
const knowledgeBaseTool = defineTool({
  key: 'knowledge_base',
  label: KNOWLEDGE_BASE_TOOLBAR_MANIFEST.label,

  visibleInScopes: KNOWLEDGE_BASE_TOOLBAR_MANIFEST.visibleInScopes,

  dependencies: {
    state: ['selectedKnowledgeBases', 'files', 'selectableKnowledgeBases'] as const,
    actions: ['setSelectedKnowledgeBases'] as const,
  },

  composer: {
    runtime: ({ context }) => {
      return <KnowledgeBaseToolRuntime context={context} />;
    },
    // info 编辑器→状态：修剪取消选择的知识库，重新添加通过粘贴标记的知识库 Token
    tokens: {
      reconcile: (draftTokens, { state, actions }) => {
        const knowledgeTokenIds = getComposerTokenIds(draftTokens, 'knowledge');
        actions.setSelectedKnowledgeBases?.((prev) => {
          const next = prev.filter((base) =>
            knowledgeTokenIds.has(composerKnowledgeBaseTokenId(base)),
          );
          const nextIds = new Set(next.map(composerKnowledgeBaseTokenId));
          let changed = next.length !== prev.length;

          for (const base of state.selectableKnowledgeBases) {
            const tokenId = composerKnowledgeBaseTokenId(base);
            if (!knowledgeTokenIds.has(tokenId) || nextIds.has(tokenId)) continue;
            next.push(base);
            nextIds.add(tokenId);
            changed = true;
          }

          return changed ? next : prev;
        });
      },
    },
  },
});

export default knowledgeBaseTool;