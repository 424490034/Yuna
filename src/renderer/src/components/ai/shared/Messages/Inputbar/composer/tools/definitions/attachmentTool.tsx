// info 附件工具定义
// info 管理文件上传附件，支持文件 Token 编辑器与状态同步

import { ATTACHMENT_TOOLBAR_MANIFEST } from '../../toolRuntime/toolbarManifests';
import { defineTool } from '../../toolRuntime/types';
import { composerFileTokenId, getComposerTokenIds } from '../../variants/shared/composerTokens';
import { AttachmentToolRuntime } from '../components/AttachmentButton';
import type { ComposerAttachment } from '../../toolRuntime/ComposerToolRuntimeProvider';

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
      return (
        <AttachmentToolRuntime
          launcher={context.launcher}
          couldAddImageFile={context.state.couldAddImageFile}
          extensions={context.state.extensions}
          files={context.state.files as ComposerAttachment[]}
          setFiles={context.actions.setFiles as React.Dispatch<React.SetStateAction<ComposerAttachment[]>>}
        />
      );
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