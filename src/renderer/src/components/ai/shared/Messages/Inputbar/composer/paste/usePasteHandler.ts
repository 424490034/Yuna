// info 粘贴处理 Hook — 移植自 cherry-studio
// info 处理文件、长文本、图片等粘贴场景，集成 pasteHandling
import { useCallback } from 'react';

import { handlePaste } from './pasteHandling';

// info 本地类型：文件类型
type FileType = 'image' | 'video' | 'audio' | 'text' | 'document' | 'other';

// info Composer 文件来源类型
type ComposerFileKind = 'pasted-text';

// info Composer 附件描述符
interface ComposerAttachment {
  fileTokenSourceId: string;
  path?: string;
  name: string;
  origin_name: string;
  ext: string;
  size: number;
  type: FileType;
  composerFileKind?: ComposerFileKind;
}

// info 导出类型
export interface UsePasteHandlerOptions {
  // info 支持的文件扩展名列表
  supportedExts: string[];
  // info 设置文件列表的回调
  setFiles: (updater: (prevFiles: ComposerAttachment[]) => ComposerAttachment[]) => void;
  // info 调整文本域大小的回调
  onResize?: () => void;
}

// info Inputbar 专用粘贴处理 Hook
// info 处理文件、长文本、图片等粘贴场景，集成 pasteHandling
export function usePasteHandler(
  text: string,
  setText: (text: string | ((prev: string) => string)) => void,
  options: UsePasteHandlerOptions,
) {
  const handlePasteEvent = useCallback(
    async (event: ClipboardEvent) => {
      return await handlePaste(
        event,
        options.supportedExts,
        options.setFiles,
        setText,
        text,
        options.onResize ?? (() => {}),
      );
    },
    [text, setText, options],
  );

  return { handlePaste: handlePasteEvent };
}