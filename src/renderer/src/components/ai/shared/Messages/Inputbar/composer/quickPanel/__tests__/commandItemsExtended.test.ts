// info 命令面板扩展测试 — 验证 action/command 种类区分和回调绑定
import { getCommandItems } from '../commandItems';
import type { CommandActionCallbacks } from '../commandItems';
import type { SuggestionActionContext } from '../QuickPanel';

describe('getCommandItems 种类区分', () => {
  it('共 8 个命令（5 action + 3 text）', () => {
    const items = getCommandItems('');
    expect(items.length).toBe(8);
  });

  it('action 命令有 kind=action 和 action 回调', () => {
    const callbacks: CommandActionCallbacks = {
      onUploadFile: jest.fn(),
      onSearchKnowledge: jest.fn(),
      onSwitchModel: jest.fn(),
      onToggleWebSearch: jest.fn(),
      onToggleThinking: jest.fn(),
    };
    const items = getCommandItems('', callbacks);
    const actionItems = items.filter((i) => i.kind === 'action');
    expect(actionItems.length).toBe(5);

    // info 验证每个 action 命令都有回调
    for (const item of actionItems) {
      expect(item.action).toBeDefined();
    }
  });

  it('action 命令回调可执行', () => {
    const onUploadFile = jest.fn();
    const callbacks: CommandActionCallbacks = { onUploadFile };
    const items = getCommandItems('', callbacks);
    const uploadItem = items.find((i) => i.id === 'cmd-upload-file');
    expect(uploadItem).toBeDefined();

    const context: SuggestionActionContext = {
      editor: {} as import('@tiptap/core').Editor,
      range: { from: 0, to: 0 },
    };
    uploadItem!.action!(context);
    expect(onUploadFile).toHaveBeenCalledWith(context);
  });

  it('text 命令有 kind=command 且无 action 回调', () => {
    const items = getCommandItems('');
    const textItems = items.filter((i) => i.kind === 'command');
    expect(textItems.length).toBe(3);

    // info 验证 text 命令无 action 回调
    for (const item of textItems) {
      expect(item.action).toBeUndefined();
    }
  });

  it('text 命令包含预期模板', () => {
    const items = getCommandItems('');
    const textItems = items.filter((i) => i.kind === 'command');
    const labels = textItems.map((i) => i.label);
    expect(labels).toContain('总结内容');
    expect(labels).toContain('翻译内容');
    expect(labels).toContain('生成代码');
  });

  it('action 命令包含预期操作', () => {
    const items = getCommandItems('');
    const actionItems = items.filter((i) => i.kind === 'action');
    const labels = actionItems.map((i) => i.label);
    expect(labels).toContain('上传文件');
    expect(labels).toContain('搜索知识库');
    expect(labels).toContain('切换模型');
    expect(labels).toContain('联网搜索');
    expect(labels).toContain('深度思考');
  });
});