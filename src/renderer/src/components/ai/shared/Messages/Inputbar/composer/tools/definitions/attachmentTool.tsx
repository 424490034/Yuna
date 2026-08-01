// info 附件工具定义
// info 管理文件上传附件，支持文件 Token 编辑器与状态同步

import { ATTACHMENT_TOOLBAR_MANIFEST } from '../../toolRuntime/toolbarManifests';
import { defineTool, type ToolRenderContext } from '../../toolRuntime/types';
import { composerFileTokenId, getComposerTokenIds } from '../../variants/shared/composerTokens';

// info 附件工具运行时上下文类型
type AttachmentToolContext = ToolRenderContext<
  readonly ['files', 'couldAddImageFile', 'extensions'],
  readonly ['setFiles']
>;

// info 附件工具运行时组件
// info TODO: 接入真实的 AttachmentButton 组件（../../components/AttachmentButton）
const AttachmentToolRuntime = ({ context: _context }: { context: AttachmentToolContext }) => {

  // info TODO: 实现 launcher 注册逻辑，展示附件上传按钮
  // info 当前为占位实现，后续需连接到文件选择器 UI

  return null;
};

// info 附件工具定义
const attachmentTool = defineTool({
  key: 'attachment',
  label: ATTACHMENT_TOOLBAR_MANIFEST.label,

  visibleInScopes: ATTACHMENT_TOOLBAR_MANIFEST.visibleInScopes,

  dependencies: {
    state: ['files', 'couldAddImageFile', 'extensions'] as const,
    actions: ['setFiles'] as const,
  },

  composer: {
    runtime: ({ context }) => {
      return <AttachmentToolRuntime context={context} />;
    },
    // info 编辑器→状态：仅保留仍在 Token 中存在的文件，单次遍历完成去重
    tokens: {
      reconcile: (draftTokens, { actions }) => {
        const fileTokenIds = getComposerTokenIds(draftTokens, 'file');
        actions.setFiles?.((prev) => {
          const seen = new Set<string>();
          const next: typeof prev = [];
          let changed = false;
          for (const file of prev) {
            const id = composerFileTokenId(file);
            if (!fileTokenIds.has(id) || seen.has(id)) {
              changed = true;
              continue;
            }
            seen.add(id);
            next.push(file);
          }
          return changed ? next : prev;
        });
      },
    },
  },
});

export default attachmentTool;