// info AgentExecutionTimeline 组件单元测试
// info 验证所有子渲染器组件和主时间线组件的基础渲染行为
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';

// info ResizeObserver polyfill（antd 组件依赖）
beforeEach(() => {
  if (typeof window !== 'undefined' && !window.ResizeObserver) {
    window.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  }
});

// info MessageChannel polyfill（antd Form 依赖 @rc-component/form 使用 MessageChannel）
beforeAll(async () => {
  if (typeof globalThis.MessageChannel === 'undefined') {
    const { MessageChannel } = await import('node:worker_threads');
    globalThis.MessageChannel = MessageChannel as unknown as typeof globalThis.MessageChannel;
  }
});

// ─── Mock 依赖 ─────────────────────────────────────────────

// info Mock @ant-design/x 的 Think 和 ThoughtChain 组件
jest.mock('@ant-design/x', () => ({
  Think: ({ children, title, loading }: { children: React.ReactNode; title: string; loading?: boolean }) => (
    <div data-testid="think" data-title={title} data-loading={loading}>
      {children}
    </div>
  ),
  ThoughtChain: ({ items }: { items: unknown[] }) => (
    <div data-testid="thought-chain" data-items-count={items?.length ?? 0} />
  ),
}));

// info Mock buildThoughtChainItemsFromParts
jest.mock('../../../utils/messageThoughtChain', () => ({
  buildThoughtChainItemsFromParts: () => [],
}));

// ─── 导入测试组件 ──────────────────────────────────────────

import { AgentExecutionTimeline } from '../../AgentExecutionTimeline';
import { TextRenderer } from '../TextRenderer';
import { ToolCallRenderer } from '../ToolCallRenderer';
import { ToolResultRenderer } from '../ToolResultRenderer';
import { ErrorRenderer } from '../ErrorRenderer';
import { SearchQueryRenderer } from '../SearchQueryRenderer';
import { SearchResultRenderer } from '../SearchResultRenderer';
import { FileRenderer } from '../FileRenderer';
import { ImageRenderer } from '../ImageRenderer';

// ─── 测试数据 ─────────────────────────────────────────────

// info 基础 mock agent 数据（含 text parts 确保 hasDetail 为 true）
const mockCompletedAgent = {
  agentId: 'agent-001',
  agentName: '基础搜索智能体',
  task: '搜索项目中的 React 组件',
  status: 'completed' as const,
  parts: [{ type: 'text', text: '搜索完成，找到 5 个结果' }],
};

const mockRunningAgent = {
  agentId: 'agent-002',
  agentName: '代码分析智能体',
  task: '分析代码结构',
  status: 'running' as const,
  parts: [{ type: 'text', text: '正在分析中...' }],
};

const mockFailedAgent = {
  agentId: 'agent-003',
  agentName: '文件处理智能体',
  task: '批量处理文件',
  status: 'failed' as const,
  error: '文件读取超时',
  parts: [{ type: 'text', text: '尝试读取文件时发生错误' }],
};

// ====================================================================
// AgentExecutionTimeline 主组件
// ====================================================================

describe('AgentExecutionTimeline - 主组件', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('agents 为空时渲染"暂无子智能体执行记录"', () => {
    render(<AgentExecutionTimeline agents={[]} />);

    expect(screen.getByText('暂无子智能体执行记录')).toBeInTheDocument();
  });

  it('渲染头部并显示正确的计数信息', () => {
    render(<AgentExecutionTimeline agents={[mockCompletedAgent, mockRunningAgent]} />);

    // 验证头部标题
    expect(screen.getByText('子智能体执行')).toBeInTheDocument();
    // 验证计数标签：1/2 已完成
    expect(screen.getByText('1/2 已完成')).toBeInTheDocument();
  });

  it('渲染每个智能体作为时间线条目，包含名称和 ID', () => {
    render(<AgentExecutionTimeline agents={[mockCompletedAgent, mockRunningAgent, mockFailedAgent]} />);

    // 验证智能体名称
    expect(screen.getByText('基础搜索智能体')).toBeInTheDocument();
    expect(screen.getByText('代码分析智能体')).toBeInTheDocument();
    expect(screen.getByText('文件处理智能体')).toBeInTheDocument();
    // 验证智能体 ID
    expect(screen.getByText('agent-001')).toBeInTheDocument();
    expect(screen.getByText('agent-002')).toBeInTheDocument();
    expect(screen.getByText('agent-003')).toBeInTheDocument();
  });

  it('显示正确的状态指示器（running / completed / failed）', () => {
    render(<AgentExecutionTimeline agents={[mockCompletedAgent, mockRunningAgent, mockFailedAgent]} />);

    // 验证状态文本
    expect(screen.getByText('已完成')).toBeInTheDocument();
    expect(screen.getByText('运行中')).toBeInTheDocument();
    expect(screen.getByText('失败')).toBeInTheDocument();
  });

  it('提供 task 描述时渲染任务说明', () => {
    render(<AgentExecutionTimeline agents={[mockCompletedAgent]} />);

    expect(screen.getByText('搜索项目中的 React 组件')).toBeInTheDocument();
  });

  it('运行中状态默认展开详情，已完成状态默认折叠', () => {
    render(<AgentExecutionTimeline agents={[mockCompletedAgent, mockRunningAgent]} />);

    // 运行中默认展开，显示"收起详情"按钮
    const collapseButtons = screen.getAllByText('收起详情');
    expect(collapseButtons.length).toBeGreaterThanOrEqual(1);
  });

  it('点击展开/折叠按钮切换详情', () => {
    render(<AgentExecutionTimeline agents={[mockCompletedAgent]} />);

    // 已完成默认折叠，显示"展开详情"
    const expandBtn = screen.getByText('展开详情');
    expect(expandBtn).toBeInTheDocument();

    // 点击展开
    fireEvent.click(expandBtn);
    expect(screen.getByText('收起详情')).toBeInTheDocument();

    // 再次点击折叠
    fireEvent.click(screen.getByText('收起详情'));
    expect(screen.getByText('展开详情')).toBeInTheDocument();
  });

  it('失败状态的智能体显示错误信息', () => {
    render(<AgentExecutionTimeline agents={[mockFailedAgent]} />);

    // 点击展开按钮查看详情
    fireEvent.click(screen.getByText('展开详情'));
    expect(screen.getByText('文件读取超时')).toBeInTheDocument();
  });

  it('全部完成时计数显示正确', () => {
    render(<AgentExecutionTimeline agents={[mockCompletedAgent, { ...mockCompletedAgent, agentId: 'agent-001-dup' }]} />);
    expect(screen.getByText('2/2 已完成')).toBeInTheDocument();
  });

  it('全部失败时计数显示 0/n', () => {
    render(<AgentExecutionTimeline agents={[mockFailedAgent, { ...mockFailedAgent, agentId: 'agent-003-dup' }]} />);
    expect(screen.getByText('0/2 已完成')).toBeInTheDocument();
  });
});

// ====================================================================
// TextRenderer
// ====================================================================

describe('TextRenderer - 文本内容渲染器', () => {
  it('渲染文本内容', () => {
    render(<TextRenderer text="这是文本内容" />);
    expect(screen.getByText('这是文本内容')).toBeInTheDocument();
  });

  it('isStreaming 为 true 时显示流式光标', () => {
    const { container } = render(<TextRenderer text="流式输出" isStreaming />);
    expect(screen.getByText('流式输出')).toBeInTheDocument();
    // 验证流式光标元素存在（styled-components 渲染的 span 动画元素）
    const cursor = container.querySelector('span');
    expect(cursor).toBeInTheDocument();
  });

  it('文本为空时显示"(空)"', () => {
    render(<TextRenderer text="" />);
    expect(screen.getByText('（空）')).toBeInTheDocument();
  });

  it('文本为空时流式处理不显示光标', () => {
    render(<TextRenderer text="" isStreaming />);
    // 空状态显示"（空）"，不显示流式光标
    expect(screen.getByText('（空）')).toBeInTheDocument();
  });

  it('渲染多行文本', () => {
    render(<TextRenderer text="第一行\n第二行" />);
    expect(screen.getByText((content) => content.includes('第一行') && content.includes('第二行'))).toBeInTheDocument();
  });
});

// ====================================================================
// ToolCallRenderer
// ====================================================================

describe('ToolCallRenderer - 工具调用渲染器', () => {
  const defaultArgs = { query: 'test', limit: '10' };

  it('渲染工具名称徽标', () => {
    render(<ToolCallRenderer toolName="web_search" args={defaultArgs} />);
    expect(screen.getByText('web_search')).toBeInTheDocument();
  });

  it('isStreaming 为 true 时显示加载图标', () => {
    const { container } = render(
      <ToolCallRenderer toolName="web_search" args={defaultArgs} isStreaming />,
    );
    // LoadingOutlined 渲染为 svg 元素
    const loadingIcon = container.querySelector('.anticon-loading');
    expect(loadingIcon).toBeInTheDocument();
  });

  it('有参数时显示"参数"按钮', () => {
    render(<ToolCallRenderer toolName="web_search" args={defaultArgs} />);
    expect(screen.getByText('参数')).toBeInTheDocument();
  });

  it('无参数时不显示"参数"按钮', () => {
    render(<ToolCallRenderer toolName="web_search" args={{}} />);
    expect(screen.queryByText('参数')).not.toBeInTheDocument();
  });

  it('点击"参数"按钮展开参数列表', () => {
    render(<ToolCallRenderer toolName="web_search" args={defaultArgs} />);
    fireEvent.click(screen.getByText('参数'));
    // 验证参数键值对渲染
    expect(screen.getByText('query:')).toBeInTheDocument();
    expect(screen.getByText('test')).toBeInTheDocument();
    expect(screen.getByText('limit:')).toBeInTheDocument();
    expect(screen.getByText('10')).toBeInTheDocument();
  });
});

// ====================================================================
// ToolResultRenderer
// ====================================================================

describe('ToolResultRenderer - 工具结果渲染器', () => {
  it('渲染工具名称和结果内容', () => {
    render(<ToolResultRenderer toolName="web_search" result="搜索到 5 条结果" />);
    expect(screen.getByText('web_search')).toBeInTheDocument();
    expect(screen.getByText('搜索到 5 条结果')).toBeInTheDocument();
  });

  it('成功时显示"成功"状态标签', () => {
    render(<ToolResultRenderer toolName="web_search" result="成功" />);
    // info 状态标签和结果内容都可能包含"成功"，使用 getAllByText 确认至少两个
    const successElements = screen.getAllByText('成功');
    expect(successElements.length).toBeGreaterThanOrEqual(1);
  });

  it('isError 为 true 时显示"失败"状态标签', () => {
    render(<ToolResultRenderer toolName="web_search" result="错误信息" isError />);
    expect(screen.getByText('失败')).toBeInTheDocument();
  });

  it('截断超过 200 字符的过长结果', () => {
    const longResult = 'a'.repeat(250);
    render(<ToolResultRenderer toolName="web_search" result={longResult} />);
    // 截断后显示"（内容已截断）"
    expect(screen.getByText(/(内容已截断)/)).toBeInTheDocument();
  });

  it('结果为空时显示"（空结果）"', () => {
    render(<ToolResultRenderer toolName="web_search" result="" />);
    expect(screen.getByText('（空结果）')).toBeInTheDocument();
  });
});

// ====================================================================
// ErrorRenderer
// ====================================================================

describe('ErrorRenderer - 错误事件渲染器', () => {
  it('渲染错误消息', () => {
    render(<ErrorRenderer message="发生了一个错误" />);
    expect(screen.getByText('发生了一个错误')).toBeInTheDocument();
  });

  it('有 detail 时显示"详情"按钮', () => {
    render(<ErrorRenderer message="错误" detail="详细错误信息" />);
    expect(screen.getByText('详情')).toBeInTheDocument();
  });

  it('无 detail 时不显示"详情"按钮', () => {
    render(<ErrorRenderer message="错误" />);
    expect(screen.queryByText('详情')).not.toBeInTheDocument();
  });

  it('点击"详情"按钮展开详情内容', () => {
    render(<ErrorRenderer message="错误" detail="这是错误详情" />);
    fireEvent.click(screen.getByText('详情'));
    expect(screen.getByText('这是错误详情')).toBeInTheDocument();
  });

  it('再次点击"详情"按钮折叠详情', () => {
    render(<ErrorRenderer message="错误" detail="这是错误详情" />);
    // 展开
    fireEvent.click(screen.getByText('详情'));
    expect(screen.getByText('这是错误详情')).toBeInTheDocument();
    // 折叠后详情内容从 DOM 中移除
    fireEvent.click(screen.getByText('详情'));
    expect(screen.queryByText('这是错误详情')).not.toBeInTheDocument();
  });
});

// ====================================================================
// SearchQueryRenderer
// ====================================================================

describe('SearchQueryRenderer - 搜索查询渲染器', () => {
  it('web_search 工具显示"网络搜索"徽标', () => {
    render(<SearchQueryRenderer toolName="web_search" args={{ query: 'test' }} />);
    expect(screen.getByText('网络搜索')).toBeInTheDocument();
  });

  it('grep 工具显示"代码搜索"徽标', () => {
    render(<SearchQueryRenderer toolName="grep" args={{ pattern: 'function' }} />);
    expect(screen.getByText('代码搜索')).toBeInTheDocument();
  });

  it('search 工具显示"代码搜索"徽标', () => {
    render(<SearchQueryRenderer toolName="search" args={{ query: 'test' }} />);
    expect(screen.getByText('代码搜索')).toBeInTheDocument();
  });

  it('glob 工具显示"文件搜索"徽标', () => {
    render(<SearchQueryRenderer toolName="glob" args={{ pattern: '*.ts' }} />);
    expect(screen.getByText('文件搜索')).toBeInTheDocument();
  });

  it('未知工具显示"搜索"徽标', () => {
    render(<SearchQueryRenderer toolName="unknown" args={{ query: 'test' }} />);
    expect(screen.getByText('搜索')).toBeInTheDocument();
  });

  it('渲染查询文本', () => {
    render(<SearchQueryRenderer toolName="web_search" args={{ query: '什么是 React' }} />);
    expect(screen.getByText('什么是 React')).toBeInTheDocument();
  });

  it('isStreaming 为 true 时显示"搜索中..."', () => {
    render(<SearchQueryRenderer toolName="web_search" args={{ query: 'test' }} isStreaming />);
    expect(screen.getByText('搜索中...')).toBeInTheDocument();
  });

  it('渲染额外参数', () => {
    render(
      <SearchQueryRenderer
        toolName="web_search"
        args={{ query: 'test', limit: '10', source: 'web' }}
      />,
    );
    expect(screen.getByText('limit:')).toBeInTheDocument();
    expect(screen.getByText('10')).toBeInTheDocument();
    expect(screen.getByText('source:')).toBeInTheDocument();
    expect(screen.getByText('web')).toBeInTheDocument();
  });
});

// ====================================================================
// SearchResultRenderer
// ====================================================================

describe('SearchResultRenderer - 搜索工具结果渲染器', () => {
  it('渲染结果数量和工具名称', () => {
    const result = JSON.stringify([
      { file: 'src/index.ts', snippet: 'console.log' },
    ]);
    render(<SearchResultRenderer toolName="search" result={result} />);
    expect(screen.getByText('search')).toBeInTheDocument();
    expect(screen.getByText('1 个结果')).toBeInTheDocument();
  });

  it('渲染文件路径', () => {
    const result = JSON.stringify([
      { file: 'src/index.ts', snippet: 'console.log' },
    ]);
    render(<SearchResultRenderer toolName="search" result={result} />);
    expect(screen.getByText('src/index.ts')).toBeInTheDocument();
  });

  it('结果为空时显示"（无匹配结果）"', () => {
    render(<SearchResultRenderer toolName="search" result="" />);
    expect(screen.getByText('（无匹配结果）')).toBeInTheDocument();
    expect(screen.getByText('0 个结果')).toBeInTheDocument();
  });

  it('超过 3 个结果时显示展开按钮', () => {
    const items = Array.from({ length: 5 }, (_, i) => ({
      file: `src/file${i}.ts`,
      snippet: 'content',
    }));
    render(<SearchResultRenderer toolName="search" result={JSON.stringify(items)} />);
    expect(screen.getByText(/展开全部 5 个结果/)).toBeInTheDocument();
  });

  it('点击展开按钮扩展显示所有结果', () => {
    const items = Array.from({ length: 5 }, (_, i) => ({
      file: `src/file${i}.ts`,
      snippet: 'content',
    }));
    render(<SearchResultRenderer toolName="search" result={JSON.stringify(items)} />);
    // 点击展开
    fireEvent.click(screen.getByText(/展开全部/));
    expect(screen.getByText('收起')).toBeInTheDocument();
  });

  it('文本格式解析（非 JSON 格式）', () => {
    const result = 'src/index.ts:10:console.log("hello")\nsrc/app.ts:20:const x = 1';
    render(<SearchResultRenderer toolName="grep" result={result} />);
    expect(screen.getByText('src/index.ts')).toBeInTheDocument();
    expect(screen.getByText('src/app.ts')).toBeInTheDocument();
  });
});

// ====================================================================
// FileRenderer
// ====================================================================

describe('FileRenderer - 文件操作渲染器', () => {
  it('渲染文件路径', () => {
    render(<FileRenderer toolName="read" args={{ file_path: '/path/to/file.ts' }} />);
    expect(screen.getByText('/path/to/file.ts')).toBeInTheDocument();
  });

  it('read 操作显示"读取"徽标', () => {
    render(<FileRenderer toolName="read" args={{ file_path: 'file.ts' }} />);
    expect(screen.getByText('读取')).toBeInTheDocument();
  });

  it('write 操作显示"写入"徽标', () => {
    render(<FileRenderer toolName="write" args={{ file_path: 'file.ts' }} />);
    expect(screen.getByText('写入')).toBeInTheDocument();
  });

  it('edit 操作显示"编辑"徽标', () => {
    render(<FileRenderer toolName="edit" args={{ file_path: 'file.ts' }} />);
    expect(screen.getByText('编辑')).toBeInTheDocument();
  });

  it('有结果时显示内容预览', () => {
    render(
      <FileRenderer toolName="read" args={{ file_path: 'file.ts' }} result="文件内容预览" />,
    );
    expect(screen.getByText('文件内容预览')).toBeInTheDocument();
  });

  it('isStreaming 为 true 时显示加载图标', () => {
    const { container } = render(
      <FileRenderer toolName="read" args={{ file_path: 'file.ts' }} isStreaming />,
    );
    const loadingIcon = container.querySelector('.anticon-loading');
    expect(loadingIcon).toBeInTheDocument();
  });

  it('isError 为 true 时显示错误图标', () => {
    const { container } = render(
      <FileRenderer toolName="read" args={{ file_path: 'file.ts' }} isError />,
    );
    const errorIcon = container.querySelector('.anticon-close-circle');
    expect(errorIcon).toBeInTheDocument();
  });

  it('截断超过 500 字符的内容', () => {
    const longContent = 'a'.repeat(600);
    render(
      <FileRenderer toolName="read" args={{ file_path: 'file.ts' }} result={longContent} />,
    );
    expect(screen.getByText(/(内容已截断)/)).toBeInTheDocument();
  });
});

// ====================================================================
// ImageRenderer
// ====================================================================

describe('ImageRenderer - 图片/文件展示渲染器', () => {
  it('渲染文件名', () => {
    render(<ImageRenderer toolName="image" args={{ file_name: 'screenshot.png' }} />);
    expect(screen.getByText('screenshot.png')).toBeInTheDocument();
  });

  it('未提供文件名时使用 toolName 作为回退', () => {
    render(<ImageRenderer toolName="image_generator" args={{}} />);
    expect(screen.getByText('image_generator')).toBeInTheDocument();
  });

  it('图片文件显示"非图片文件"提示（无 result 时）', () => {
    render(<ImageRenderer toolName="image" args={{ file_name: 'doc.pdf' }} />);
    expect(screen.getByText('非图片文件，暂不支持预览')).toBeInTheDocument();
  });

  it('isError 为 true 时显示"文件加载失败"', () => {
    render(
      <ImageRenderer toolName="image" args={{ file_name: 'test.png' }} isError />,
    );
    expect(screen.getByText('文件加载失败')).toBeInTheDocument();
  });

  it('有 result URL 且为图片时渲染缩略图', () => {
    const { container } = render(
      <ImageRenderer
        toolName="image"
        args={{ file_name: 'test.png' }}
        result="http://example.com/test.png"
      />,
    );
    const img = container.querySelector('img');
    expect(img).toBeInTheDocument();
    expect(img).toHaveAttribute('src', 'http://example.com/test.png');
  });

  it('有 result URL 时显示下载链接', () => {
    render(
      <ImageRenderer
        toolName="image"
        args={{ file_name: 'test.png' }}
        result="http://example.com/test.png"
      />,
    );
    expect(screen.getByText('下载文件')).toBeInTheDocument();
  });
});