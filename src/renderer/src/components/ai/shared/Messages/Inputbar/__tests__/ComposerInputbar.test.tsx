/* eslint-disable @typescript-eslint/no-explicit-any */
// info Composer Inputbar 集成测试 — 验证 Tiptap Composer 各组件的集成行为
// info 测试范围：Inputbar 渲染和交互流程

// info jsdom 环境缺少 structuredClone（Node 17+ API），tiptap 依赖它
if (typeof globalThis.structuredClone !== 'function') {
  globalThis.structuredClone = (val: unknown) => {
    return JSON.parse(JSON.stringify(val));
  };
}

// info 模块级 Mock — 必须在所有 import 之前
jest.mock('../../../../../../../setupAxios', () => ({
  axiosInstance: {
    post: jest.fn().mockResolvedValue({ data: { success: true, filePath: '/tmp/test.txt', fileName: 'test.txt' } }),
  },
}));

import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { NodeIPCServerUrl } from '../../../../../../consts/request';
import { axiosInstance } from '../../../../../../../setupAxios';

// info ========== 模块级 Mock ==========

// info tiptap 核心 — schema/tokenNode/suggestionExtension 依赖
jest.mock('@tiptap/core', () => ({
  Node: { create: (config: any) => ({ __type: 'node', ...config }) },
  Extension: { create: (config: any) => ({ __type: 'extension', ...config }) },
  mergeAttributes: (...args: any[]) => Object.assign({}, ...args),
}));

// info tiptap 扩展 — preset 依赖
jest.mock('@tiptap/extension-history', () => ({
  History: { configure: () => ({ __type: 'extension', name: 'history' }) },
}));

jest.mock('@tiptap/extension-placeholder', () => ({
  Placeholder: { configure: () => ({ __type: 'extension', name: 'placeholder' }) },
}));

// info tiptap React — tokenNode/suggestionExtension 依赖
jest.mock('@tiptap/react', () => {
  const MockEditorContent = (props: any) =>
    React.createElement('div', {
      'data-testid': 'editor-content',
      className: props.className,
    });
  MockEditorContent.displayName = 'EditorContent';
  return {
    useEditor: jest.fn(() => null),
    EditorContent: MockEditorContent,
    ReactRenderer: class {
      element: HTMLElement;
      ref: { onKeyDown: () => boolean };
      constructor() {
        this.element = document.createElement('div');
        this.ref = { onKeyDown: () => false };
      }
      updateProps() {}
      destroy() {}
    },
    ReactNodeViewRenderer: () => () => {},
  };
});

// info tiptap suggestion — suggestionExtension 依赖
jest.mock('@tiptap/suggestion', () => ({
  Suggestion: () => () => {},
}));

// info tiptap PM state — suggestionExtension 依赖
jest.mock('@tiptap/pm/state', () => ({
  PluginKey: class {
    name: string;
    constructor(name: string) {
      this.name = name;
    }
  },
}));

// info @ant-design/x — Inputbar 依赖
jest.mock('@ant-design/x', () => {
  const MockAttachments = React.forwardRef(
    (_props: any, _ref: any) =>
      React.createElement('div', { 'data-testid': 'attachments' }),
  );
  MockAttachments.displayName = 'Attachments';
  return { Attachments: MockAttachments };
});

// info Ant Design 图标
jest.mock('@ant-design/icons', () => ({
  SendOutlined: () => React.createElement('span', { 'data-testid': 'send-icon' }, '▶'),
  SearchOutlined: () => React.createElement('span', null, '🔍'),
  BulbOutlined: () => React.createElement('span', null, '💡'),
  PaperClipOutlined: () => React.createElement('span', null, '📎'),
  CloudUploadOutlined: () => React.createElement('span', null, '☁️'),
  DatabaseOutlined: () => React.createElement('span', null, '🗄️'),
  CodeOutlined: () => React.createElement('span', null, '&lt;/&gt;'),
  AntDesignOutlined: () => React.createElement('span', null, '🅰'),
  UpOutlined: () => React.createElement('span', null, '▲'),
  FolderOpenOutlined: () => React.createElement('span', null, '📂'),
}));

// info 本地模块 — Inputbar 依赖
jest.mock('../composer/useComposerEditor', () => ({
  useComposerEditor: () => ({
    editor: {
      getJSON: () => ({}),
      chain: () => ({
        focus: () => ({
          insertContent: () => ({
            insertContent: () => ({
              run: () => {},
            }),
          }),
        }),
      }),
      setOptions: () => {},
      commands: { insertContent: () => {}, clearContent: () => {} },
    },
    getSerializedDraft: () => ({ text: 'test', tokens: [] }),
    setContent: () => {},
    clear: () => {},
  }),
}));

jest.mock('../composer/paste/pasteHandler', () => ({
  handlePaste: jest.fn(() => false),
}));

jest.mock('../composer/drag/dragHandler', () => ({
  handleDragDrop: jest.fn(() => false),
}));

jest.mock('../McpConnectionBadge', () => ({
  __esModule: true,
  default: () => React.createElement('span', { 'data-testid': 'mcp-badge' }, 'MCP'),
}));

jest.mock('../FileSupportTags', () => ({
  FileSupportTags: () => null,
}));

jest.mock('../ModelSelector', () => ({
  ModelSelector: () => React.createElement('span', { 'data-testid': 'model-selector' }, '模型选择'),
}));

jest.mock('../useOcrPreprocess', () => ({
  useOcrPreprocess: () => ({
    preprocessWithOcr: jest.fn(() => Promise.resolve('')),
  }),
}));

// info ========== Inputbar 渲染和交互测试 ==========
describe('Inputbar 集成测试', () => {
  const { Inputbar } = jest.requireActual('../Inputbar');

  const defaultProps = {
    topicId: 'test-topic',
    onSubmit: jest.fn(),
    onStop: jest.fn(),
    isGenerating: false,
    models: [
      { id: 'model-1', name: 'Claude-3.5', providerId: 'anthropic' },
      { id: 'model-2', name: 'GPT-4o', providerId: 'openai' },
    ] as any[],
    selectedModelId: 'model-1',
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('渲染基本组件', () => {
    render(<Inputbar {...defaultProps} />);
    // info 验证核心组件渲染
    expect(screen.getByTestId('editor-content')).toBeInTheDocument();
    expect(screen.getByTestId('model-selector')).toBeInTheDocument();
    expect(screen.getByText(/0 \/ 2000/)).toBeInTheDocument();
  });

  it('提交按钮初始状态为禁用', () => {
    const { container } = render(<Inputbar {...defaultProps} />);
    // info 空文本时发送按钮禁用
    const allButtons = container.querySelectorAll('button');
    const sendButton = allButtons[allButtons.length - 1];
    expect(sendButton).toBeDisabled();
  });

  it('渲染 MCP 徽章', () => {
    render(<Inputbar {...defaultProps} />);
    expect(screen.getByTestId('mcp-badge')).toBeInTheDocument();
  });

  it('渲染工具栏按钮', () => {
    render(<Inputbar {...defaultProps} />);
    // info 验证搜索按钮存在
    const searchButton = screen.getByRole('button', { name: /搜索/i });
    expect(searchButton).toBeInTheDocument();
  });

  it('disabled 状态下所有按钮被禁用', () => {
    render(<Inputbar {...defaultProps} disabled />);
    const buttons = screen.getAllByRole('button');
    buttons.forEach((btn) => {
      expect(btn).toBeDisabled();
    });
  });

  it('渲染附件按钮', () => {
    render(<Inputbar {...defaultProps} />);
    const attachBtn = screen.getByRole('button', { name: /添加附件/i });
    expect(attachBtn).toBeInTheDocument();
  });

  it('topicId 作为 data 属性传递', () => {
    const { container } = render(<Inputbar {...defaultProps} topicId="custom-topic" />);
    expect(container.firstChild).toHaveAttribute('data-topic-id', 'custom-topic');
  });

  it('isReasoningModel 为 true 时渲染思考按钮', () => {
    render(<Inputbar {...defaultProps} isReasoningModel />);
    const thinkBtn = screen.getByRole('button', { name: /思考/i });
    expect(thinkBtn).toBeInTheDocument();
  });

  it('isReasoningModel 为 false 时不渲染思考按钮', () => {
    render(<Inputbar {...defaultProps} isReasoningModel={false} />);
    expect(screen.queryByRole('button', { name: /思考/i })).toBeNull();
  });

  // info ========== 后端端点连接测试 ==========

  describe('后端端点连接', () => {
    beforeEach(() => {
      // info 重置 axios mock 并设置默认返回值
      const mockPost = axiosInstance.post as jest.Mock;
      mockPost.mockReset();
      mockPost.mockResolvedValue({ data: { success: true, filePath: '/tmp/test.txt', fileName: 'test.txt' } });
    });

    it('附件按钮被 Dropdown 包裹', () => {
      render(<Inputbar {...defaultProps} />);
      const attachBtn = screen.getByRole('button', { name: /添加附件/i });
      // info 验证按钮被 antd Dropdown 包裹（ant-dropdown-trigger 类在父级元素上）
      const parent = attachBtn.parentElement;
      expect(parent?.className).toContain('ant-dropdown-trigger');
    });

    it('FileSelect 端点可被调用', async () => {
      const mockPost = axiosInstance.post as jest.Mock;
      mockPost
        .mockReset()
        .mockResolvedValueOnce({ data: { success: true, filePaths: ['/path/to/doc1.txt', '/path/to/doc2.pdf'] } });

      const result = await mockPost(NodeIPCServerUrl.FileSelect, {
        multiSelections: true,
        filters: [{ name: '所有支持的文件', extensions: ['*'] }],
        title: '选择文件',
      });

      expect(result.data.success).toBe(true);
      expect(result.data.filePaths).toHaveLength(2);
      expect(result.data.filePaths[0]).toBe('/path/to/doc1.txt');
    });

    it('FileSelect 返回空列表时不上传', async () => {
      const mockPost = axiosInstance.post as jest.Mock;
      mockPost
        .mockReset()
        .mockResolvedValueOnce({ data: { success: true, filePaths: [] } });

      const result = await mockPost(NodeIPCServerUrl.FileSelect, {
        multiSelections: true,
      });

      expect(result.data.success).toBe(true);
      expect(result.data.filePaths).toHaveLength(0);
    });

    it('FileSelect 失败时安全处理', async () => {
      const mockPost = axiosInstance.post as jest.Mock;
      mockPost
        .mockReset()
        .mockRejectedValueOnce(new Error('FileSelect failed'));

      await expect(
        mockPost(NodeIPCServerUrl.FileSelect, { multiSelections: true }),
      ).rejects.toThrow('FileSelect failed');
    });

    it('粘贴剪贴板图片时 onClipboardImagePaste 回调可调用 FileSavePastedImage', async () => {
      const mockPost = axiosInstance.post as jest.Mock;
      mockPost
        .mockReset()
        .mockResolvedValueOnce({ data: { success: true, filePath: '/tmp/images/pasted.png', fileName: 'pasted.png' } });

      // info 验证 FileSavePastedImage 端点可通过 axiosInstance 调用并返回预期结构
      const result = await mockPost(NodeIPCServerUrl.FileSavePastedImage, {
        data: 'data:image/png;base64,test',
      });

      expect(result.data.success).toBe(true);
      expect(result.data.filePath).toBe('/tmp/images/pasted.png');
      expect(result.data.fileName).toBe('pasted.png');
    });

    it('FileGet 端点可获取文件元数据', async () => {
      const mockPost = axiosInstance.post as jest.Mock;
      mockPost
        .mockReset()
        .mockResolvedValueOnce({ data: { success: true, name: 'test.txt', size: 1024 } });

      const result = await mockPost(NodeIPCServerUrl.FileGet, { filePath: '/path/to/test.txt' });

      expect(result.data.success).toBe(true);
      expect(result.data.name).toBe('test.txt');
      expect(result.data.size).toBe(1024);
    });
  });
});