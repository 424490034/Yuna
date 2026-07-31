// info 智能粘贴处理 — 根据粘贴内容类型执行不同行为
// info 文本优先（与 cherry-studio 对齐），然后文件/图片，最后长文本走文件 token
// info 不支持的文件类型弹出 toast 提示
import type { Editor } from '@tiptap/core';
import { v4 as uuidv4 } from 'uuid';

// info 长文本阈值（字符数）
const LONG_TEXT_THRESHOLD = 5000;

// info 支持的文件扩展名集合
const SUPPORTED_EXTENSIONS = new Set([
  '.txt', '.md', '.json', '.csv', '.xml', '.yaml', '.yml',
  '.ts', '.tsx', '.js', '.jsx', '.py', '.java', '.go', '.rs', '.cpp', '.c', '.h',
  '.html', '.css', '.scss', '.less',
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp',
  '.pdf', '.doc', '.docx',
  '.zip', '.tar', '.gz', '.rar',
]);

// info 获取文件扩展名
function getExtension(name: string): string {
  const dotIndex = name.lastIndexOf('.');
  return dotIndex !== -1 ? name.slice(dotIndex).toLowerCase() : '';
}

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

// info 智能粘贴处理主函数（同步版本）
// info 返回 true 表示已处理粘贴事件，false 表示让 tiptap 默认处理
export function handlePaste(
  editor: Editor,
  event: ClipboardEvent,
  options: {
    /* 附件上传回调，用于文件粘贴 */
    onFilePaste?: (file: File) => void;
    /* 打开附件面板回调 */
    onAttachmentsOpen?: () => void;
    /* 长文本粘贴回调，由调用方处理异步保存到后端 */
    onLongTextPaste?: (text: string, editor: Editor) => void;
    /* 剪贴板图片（截图）粘贴回调，由调用方保存到后端 */
    onClipboardImagePaste?: (blob: Blob) => void;
    /* 不支持的文件回调 */
    onUnsupportedFile?: (fileName: string) => void;
  },
): boolean {
  const clipboardData = event.clipboardData;
  if (!clipboardData) return false;

  // info 1. 优先处理文本粘贴（与 cherry-studio 对齐）
  const text = clipboardData.getData('text/plain');
  if (text) {
    // info 1a. 长文本 → 保存为临时文件，走 file token
    if (text.length > LONG_TEXT_THRESHOLD) {
      event.preventDefault();
      if (options.onLongTextPaste) {
        options.onLongTextPaste(text, editor);
      } else {
        insertFileToken(
          editor,
          `长文本 (${text.length} 字符)`,
          `[长文本: ${text.length} 字符]`,
          { type: 'long-text', textLength: text.length },
        );
      }
      return true;
    }
    // info 1b. 短文本 → 让 tiptap 默认处理
    return false;
  }

  // info 2. 处理文件粘贴（仅无文本时）
  const files = clipboardData.files;
  if (files.length > 0) {
    let hasUnsupported = false;
    for (const file of Array.from(files)) {
      const ext = getExtension(file.name);
      if (SUPPORTED_EXTENSIONS.has(ext) || file.type.startsWith('image/')) {
        options.onFilePaste?.(file);
      } else {
        hasUnsupported = true;
        options.onUnsupportedFile?.(file.name);
      }
    }
    if (!hasUnsupported) {
      options.onAttachmentsOpen?.();
    }
    return true;
  }

  // info 3. 处理剪贴板图片（非文件图片，如截图）
  const items = clipboardData.items;
  if (items) {
    for (const item of Array.from(items)) {
      if (item.kind === 'image') {
        event.preventDefault();
        const blob = item.getAsFile();
        if (blob) {
          options.onClipboardImagePaste?.(blob);
        }
        return true;
      }
    }
  }

  // info 4. 默认：让 tiptap 处理
  return false;
}
