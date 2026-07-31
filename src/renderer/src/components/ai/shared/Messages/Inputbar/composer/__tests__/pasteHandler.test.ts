/* eslint-disable @typescript-eslint/no-explicit-any */
// info 粘贴处理测试 — 验证智能粘贴逻辑
import { handlePaste } from '../paste/pasteHandler';

// info uuid mock
jest.mock('uuid', () => ({
  v4: () => 'mock-uuid-123',
}));

// info 创建模拟编辑器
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

describe('handlePaste', () => {
  it('无剪贴板数据时返回 false', () => {
    const editor = createMockEditor();
    const event = { clipboardData: null } as unknown as ClipboardEvent;
    const result = handlePaste(editor, event, {});
    expect(result).toBe(false);
  });

  it('短文本粘贴返回 false（由 tiptap 默认处理）', () => {
    const editor = createMockEditor();
    const clipboardData = {
      getData: () => 'hello',
      files: [] as any,
      items: [],
      types: [],
    } as unknown as DataTransfer;
    const event = { clipboardData, preventDefault: jest.fn() } as unknown as ClipboardEvent;
    const result = handlePaste(editor, event, {});
    expect(result).toBe(false);
  });
});