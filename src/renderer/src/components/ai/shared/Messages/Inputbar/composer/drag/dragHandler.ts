// info 拖拽处理 — 文件拖拽上传
// info 文件 → 过滤支持类型，插入 file token
import type { Editor } from '@tiptap/core';
import { v4 as uuidv4 } from 'uuid';

// info 支持的文件扩展名
const SUPPORTED_EXTENSIONS = new Set([
  '.txt', '.md', '.json', '.csv', '.xml', '.yaml', '.yml',
  '.ts', '.tsx', '.js', '.jsx', '.py', '.java', '.go', '.rs', '.cpp', '.c', '.h',
  '.html', '.css', '.scss', '.less',
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp',
  '.pdf', '.doc', '.docx',
  '.zip', '.tar', '.gz', '.rar',
]);

// info 在编辑器中插入 file token
function insertFileToken(
  editor: Editor,
  label: string,
  promptText: string,
  payload?: Record<string, unknown>,
): void {
  editor
    .chain()
    .focus()
    .insertContent({
      type: 'composerToken',
      attrs: {
        id: `file-${uuidv4()}`,
        kind: 'file',
        label,
        promptText,
        payload,
      },
    })
    .insertContent(' ')
    .run();
}

// info 检查是否为图片类型
function isImageType(type: string): boolean {
  return type.startsWith('image/');
}

// info 获取文件扩展名
function getExtension(name: string): string {
  const dotIndex = name.lastIndexOf('.');
  return dotIndex !== -1 ? name.slice(dotIndex).toLowerCase() : '';
}

// info 处理拖拽文件（同步版本）
// info 返回 true 表示已处理拖拽事件，false 表示让 tiptap 默认处理
export function handleDragDrop(
  editor: Editor,
  files: File[],
  options?: {
    /* 文件拖放回调，由调用方处理异步上传到后端 */
    onFileDrop?: (file: File, editor: Editor) => void;
    /* 不支持的文件的回调 */
    onUnsupportedFile?: (file: File) => void;
  },
): boolean {
  if (files.length === 0) return false;

  for (const file of files) {
    const ext = getExtension(file.name);

    // info 跳过不支持的文件类型
    if (!SUPPORTED_EXTENSIONS.has(ext) && !isImageType(file.type)) {
      options?.onUnsupportedFile?.(file);
      continue;
    }

    // info 优先使用回调（后端异步上传），否则降级为直接插入 token
    if (options?.onFileDrop) {
      options.onFileDrop(file, editor);
    } else {
      insertFileToken(editor, file.name, `[文件: ${file.name}]`, {
        type: 'dragged-file',
        fileName: file.name,
        fileType: file.type,
        fileSize: file.size,
      });
    }
  }

  return true;
}