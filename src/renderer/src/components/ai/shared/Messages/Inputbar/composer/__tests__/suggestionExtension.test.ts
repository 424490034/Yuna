// info 建议面板扩展测试 — 验证 handleSuggestionCommand 分流逻辑和 createDefaultSuggestionSources
import {
  createDefaultSuggestionSources,
  type ComposerSuggestionSource,
} from '../suggestionExtension';
import type { QuickPanelItem, SuggestionActionContext } from '../quickPanel/suggestionItem';

// info 构建模拟 Editor（最小 mock，支持链式调用 .chain().focus().deleteRange().insertContent().run()）
function makeMockEditor() {
  const chainResult = {
    focus: jest.fn().mockReturnThis(),
    deleteRange: jest.fn().mockReturnThis(),
    insertContent: jest.fn().mockReturnThis(),
    run: jest.fn(),
  };
  const chain = jest.fn().mockReturnValue(chainResult);

  return {
    chain,
    state: {
      doc: {
        content: { size: 100 },
        textBetween: jest.fn().mockReturnValue(''),
        // info 实体引用插入路径需要 doc.descendants（防重复检查），mock 为空遍历
        descendants: jest.fn(),
        // info 输入长度预算检查读取 textContent.length，mock 为空字符串
        textContent: '',
      },
    },
  } as unknown as import('@tiptap/core').Editor;
}

// info 构建模拟 Range
function makeMockRange(from = 0, to = 5): import('@tiptap/core').Range {
  return { from, to };
}

describe('createDefaultSuggestionSources', () => {
  it('创建四个默认建议源（/  @  #  $）', () => {
    const sources = createDefaultSuggestionSources();
    expect(sources).toHaveLength(4);
    expect(sources[0].char).toBe('/');
    expect(sources[0].pluginKey).toBe('composer-slash-suggestion');
    expect(sources[1].char).toBe('@');
    expect(sources[1].pluginKey).toBe('composer-at-suggestion');
    expect(sources[2].char).toBe('#');
    expect(sources[2].pluginKey).toBe('composer-hash-suggestion');
    expect(sources[3].char).toBe('$');
    expect(sources[3].pluginKey).toBe('composer-dollar-suggestion');
  });

  it('每个源都使用 handleSuggestionCommand', () => {
    const sources = createDefaultSuggestionSources();
    for (const source of sources) {
      expect(source.command).toBeDefined();
    }
  });

  it('注入 onActiveChange 回调', () => {
    const onActiveChange = jest.fn(
      (_source: ComposerSuggestionSource) => () => {},
    );
    const sources = createDefaultSuggestionSources(onActiveChange);
    expect(onActiveChange).toHaveBeenCalledTimes(4);
    for (const source of sources) {
      expect(source.onActiveChange).toBeDefined();
    }
  });

  it('注入 onExit 回调', () => {
    const onExit = jest.fn(
      (_source: ComposerSuggestionSource) => () => {},
    );
    const sources = createDefaultSuggestionSources(undefined, onExit);
    expect(onExit).toHaveBeenCalledTimes(4);
    for (const source of sources) {
      expect(source.onExit).toBeDefined();
    }
  });

  it('注入 onKeyDown 回调', () => {
    const onKeyDown = jest.fn(
      (_source: ComposerSuggestionSource) => () => false,
    );
    const sources = createDefaultSuggestionSources(undefined, undefined, onKeyDown);
    expect(onKeyDown).toHaveBeenCalledTimes(4);
    for (const source of sources) {
      expect(source.onKeyDown).toBeDefined();
    }
  });

  it('允许前缀包含空格和换行（/ 额外允许制表符）', () => {
    const sources = createDefaultSuggestionSources();
    // info / 源允许空格、换行、制表符
    expect(sources[0].allowedPrefixes).toEqual([' ', '\n', '\t']);
    // info @ # $ 源仅允许空格和换行
    for (let i = 1; i < sources.length; i++) {
      expect(sources[i].allowedPrefixes).toEqual([' ', '\n']);
    }
  });
});

describe('handleSuggestionCommand (通过 source.command 间接测试)', () => {
  it('action 命令执行回调，不插入 token', () => {
    const sources = createDefaultSuggestionSources();
    const slashSource = sources[0];
    const editor = makeMockEditor();
    const range = makeMockRange();

    const actionMock = jest.fn();
    const actionItem: QuickPanelItem = {
      id: 'cmd-test',
      kind: 'action',
      label: '测试操作',
      promptText: '测试',
      action: actionMock,
    };

    slashSource.command(editor, range, actionItem);

    // info action 回调被调用
    expect(actionMock).toHaveBeenCalledTimes(1);
    // info 传递了 editor 和 range
    const callArg: SuggestionActionContext = actionMock.mock.calls[0][0];
    expect(callArg.editor).toBe(editor);
    expect(callArg.range).toBe(range);
    // info 不应插入 token
    expect(editor.chain).not.toHaveBeenCalled();
  });

  it('action 命令无回调时插入 token', () => {
    const sources = createDefaultSuggestionSources();
    const slashSource = sources[0];
    const editor = makeMockEditor();
    const range = makeMockRange();

    const actionItem: QuickPanelItem = {
      id: 'cmd-no-callback',
      kind: 'action',
      label: '无回调操作',
      promptText: '无回调',
      // info 无 action 回调
    };

    slashSource.command(editor, range, actionItem);

    // info 应插入 token
    expect(editor.chain).toHaveBeenCalled();
  });

  it('command 类型插入 token 到编辑器', () => {
    const sources = createDefaultSuggestionSources();
    const slashSource = sources[0];
    const editor = makeMockEditor();
    const range = makeMockRange();

    const commandItem: QuickPanelItem = {
      id: 'cmd-summarize',
      kind: 'command',
      label: '总结内容',
      promptText: '请帮我总结以下内容',
      icon: '📝',
    };

    slashSource.command(editor, range, commandItem);

    // info 应调用编辑器链
    expect(editor.chain).toHaveBeenCalled();
  });

  it('reference 类型插入 token 携带 payload', () => {
    const sources = createDefaultSuggestionSources();
    const atSource = sources[1];
    const editor = makeMockEditor();
    const range = makeMockRange();

    const refItem: QuickPanelItem = {
      id: 'ref-123',
      kind: 'reference',
      label: '测试对话',
      promptText: '测试对话',
      payload: {
        conversationId: 'conv-123',
        title: '测试对话',
      },
    };

    atSource.command(editor, range, refItem);

    // info 应调用编辑器链插入 token
    expect(editor.chain).toHaveBeenCalled();
  });

  it('knowledge 类型插入 token 携带 knowledgeBaseId', () => {
    const sources = createDefaultSuggestionSources();
    const hashSource = sources[2];
    const editor = makeMockEditor();
    const range = makeMockRange();

    const kbItem: QuickPanelItem = {
      id: 'kb-1',
      kind: 'knowledge',
      label: '知识库A',
      promptText: '知识库A',
      payload: {
        knowledgeBaseId: 1,
      },
    };

    hashSource.command(editor, range, kbItem);

    // info 应调用编辑器链插入 token
    expect(editor.chain).toHaveBeenCalled();
  });
});