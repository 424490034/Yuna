/* eslint-disable @typescript-eslint/no-explicit-any */
// info pasteHandler 单元测试 — 测试智能粘贴行为的各个分支
// info 测试范围：剪贴板图片粘贴、文件粘贴、长文本粘贴、默认粘贴

import { handlePaste } from '../pasteHandler';
import type { Editor } from '@tiptap/core';

// info ========== 工具函数 ==========

// info 创建 mock Editor（clipboard image 路径不使用 editor，仅需最小 mock）
function createMockEditor(): Editor {
  return {} as unknown as Editor;
}

// info 创建 mock ClipboardEvent
function createMockEvent(overrides: {
  files?: File[];
  text?: string;
  imageItem?: { kind: string; blob: Blob | null };
  noItems?: boolean;
}): ClipboardEvent {
  const { files = [], text = '', imageItem, noItems = false } = overrides;

  // info 构建 items 数组（模拟 DataTransferItemList）
  const items: any[] = [];
  if (!noItems && imageItem) {
    items.push({ kind: imageItem.kind, type: imageItem.blob?.type || '', getAsFile: () => imageItem.blob });
  }

  return {
    clipboardData: {
      files: files as any,
      items: (noItems ? undefined : items) as any,
      getData: (_type: string) => text,
    },
    preventDefault: jest.fn(),
  } as unknown as ClipboardEvent;
}

// info ========== 测试用例 ==========

describe('pasteHandler', () => {
  let editor: Editor;
  let onFilePaste: jest.Mock;
  let onAttachmentsOpen: jest.Mock;
  let onLongTextPaste: jest.Mock;
  let onClipboardImagePaste: jest.Mock;

  beforeEach(() => {
    editor = createMockEditor();
    onFilePaste = jest.fn();
    onAttachmentsOpen = jest.fn();
    onLongTextPaste = jest.fn();
    onClipboardImagePaste = jest.fn();
  });

  // info ========== 1.5. 剪贴板图片粘贴 ==========

  describe('剪贴板图片粘贴（截图）', () => {
    it('检测到剪贴板图片时调用 onClipboardImagePaste 并返回 true', () => {
      const blob = new Blob(['test-image'], { type: 'image/png' });
      const event = createMockEvent({
        imageItem: { kind: 'image', blob },
      });

      const result = handlePaste(editor, event, { onClipboardImagePaste });

      expect(result).toBe(true);
      expect(onClipboardImagePaste).toHaveBeenCalledTimes(1);
      expect(onClipboardImagePaste).toHaveBeenCalledWith(blob);
      expect(event.preventDefault).toHaveBeenCalled();
    });

    it('文本优先于剪贴板图片（长文本时走 onLongTextPaste）', () => {
      const blob = new Blob(['test'], { type: 'image/png' });
      const event = createMockEvent({
        imageItem: { kind: 'image', blob },
        text: 'x'.repeat(6000),
      });

      const result = handlePaste(editor, event, {
        onClipboardImagePaste,
        onLongTextPaste,
      });

      expect(result).toBe(true);
      expect(onLongTextPaste).toHaveBeenCalledTimes(1);
      expect(onClipboardImagePaste).not.toHaveBeenCalled();
    });

    it('没有剪贴板图片时不调用 onClipboardImagePaste', () => {
      const event = createMockEvent({ text: 'hello' });

      const result = handlePaste(editor, event, { onClipboardImagePaste });

      expect(result).toBe(false);
      expect(onClipboardImagePaste).not.toHaveBeenCalled();
    });

    it('clipboardData.items 为 undefined 时安全跳过', () => {
      const event = createMockEvent({ noItems: true, text: 'hello' });

      const result = handlePaste(editor, event, { onClipboardImagePaste });

      expect(result).toBe(false);
      expect(onClipboardImagePaste).not.toHaveBeenCalled();
    });

    it('getAsFile 返回 null 时不调用 onClipboardImagePaste', () => {
      const event = createMockEvent({
        imageItem: { kind: 'image', blob: null },
      });

      const result = handlePaste(editor, event, { onClipboardImagePaste });

      expect(result).toBe(true);
      expect(onClipboardImagePaste).not.toHaveBeenCalled();
      expect(event.preventDefault).toHaveBeenCalled();
    });
  });

  // info ========== 1. 文件粘贴 ==========

  describe('文件粘贴', () => {
    it('粘贴文件时调用 onFilePaste 和 onAttachmentsOpen', () => {
      const file = new File(['test'], 'test.txt', { type: 'text/plain' });
      const event = createMockEvent({ files: [file] });

      const result = handlePaste(editor, event, {
        onFilePaste,
        onAttachmentsOpen,
      });

      expect(result).toBe(true);
      expect(onFilePaste).toHaveBeenCalledTimes(1);
      expect(onFilePaste).toHaveBeenCalledWith(file);
      expect(onAttachmentsOpen).toHaveBeenCalledTimes(1);
    });

    it('文件粘贴优先于剪贴板图片', () => {
      const file = new File(['test'], 'test.txt', { type: 'text/plain' });
      const blob = new Blob(['test'], { type: 'image/png' });
      const event = createMockEvent({
        files: [file],
        imageItem: { kind: 'image', blob },
      });

      const result = handlePaste(editor, event, {
        onFilePaste,
        onClipboardImagePaste,
      });

      expect(result).toBe(true);
      expect(onFilePaste).toHaveBeenCalledTimes(1);
      expect(onClipboardImagePaste).not.toHaveBeenCalled();
    });

    it('没有文件时调用 onFilePaste', () => {
      const event = createMockEvent({});

      const result = handlePaste(editor, event, { onFilePaste });

      expect(result).toBe(false);
      expect(onFilePaste).not.toHaveBeenCalled();
    });
  });

  // info ========== 2. 长文本粘贴 ==========

  describe('长文本粘贴', () => {
    it('文本超过 5000 字符时调用 onLongTextPaste', () => {
      const longText = 'x'.repeat(5001);
      const event = createMockEvent({ text: longText });

      const result = handlePaste(editor, event, {
        onLongTextPaste,
        onClipboardImagePaste,
      });

      expect(result).toBe(true);
      expect(onLongTextPaste).toHaveBeenCalledTimes(1);
      expect(onLongTextPaste).toHaveBeenCalledWith(longText, editor);
      expect(event.preventDefault).toHaveBeenCalled();
    });

    it('文本长度不超过阈值时不调用 onLongTextPaste', () => {
      const shortText = 'hello world';
      const event = createMockEvent({ text: shortText });

      const result = handlePaste(editor, event, { onLongTextPaste });

      expect(result).toBe(false);
      expect(onLongTextPaste).not.toHaveBeenCalled();
    });
  });

  // info ========== 3. 边界情况 ==========

  describe('边界情况', () => {
    it('clipboardData 为 null 时返回 false', () => {
      const event = { clipboardData: null } as unknown as ClipboardEvent;

      const result = handlePaste(editor, event, {});

      expect(result).toBe(false);
    });

    it('options 为空对象时安全处理', () => {
      const event = createMockEvent({ text: 'hello' });

      const result = handlePaste(editor, event, {});

      expect(result).toBe(false);
    });
  });
});