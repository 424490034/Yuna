/* eslint-disable @typescript-eslint/no-explicit-any */
// info 拖拽处理测试 — 验证文件拖拽逻辑
import { handleDragDrop } from '../drag/dragHandler';

// info uuid mock
jest.mock('uuid', () => ({
  v4: () => 'mock-uuid-123',
}));

function createMockEditor() {
  return {
    chain: () => ({
      focus: () => ({
        insertContent: () => ({
          insertContent: () => ({
            run: () => {},
          }),
        }),
      }),
    }),
    focus: () => {},
  } as any;
}

describe('handleDragDrop', () => {
  it('空文件列表返回 false', () => {
    const editor = createMockEditor();
    const result = handleDragDrop(editor, []);
    expect(result).toBe(false);
  });

  it('图片文件返回 true', () => {
    const editor = createMockEditor();
    const file = new File([''], 'test.png', { type: 'image/png' });
    Object.defineProperty(file, 'size', { value: 1024 });
    const result = handleDragDrop(editor, [file]);
    expect(result).toBe(true);
  });

  it('文本文件返回 true', () => {
    const editor = createMockEditor();
    const file = new File(['content'], 'test.txt', { type: 'text/plain' });
    const result = handleDragDrop(editor, [file]);
    expect(result).toBe(true);
  });
});